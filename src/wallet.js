// Base wallet: generates an Ethereum wallet on first run, encrypts the
// private key at rest (AES-256-GCM, scrypt from WALLET_PASSPHRASE), and
// never prints it. Holds USDC/USDT on Base; gas is paid in Base ETH, so
// keep ~$0.50 of Base ETH in the wallet or it cannot send anything
// (it can still receive).
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import path from 'node:path';
import { CONFIG } from '../config.js';

const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bd029029';
const USDT_BASE = '0xfde4C7282bD669D967B6A2E33A0E5c25A1e0C6F8C4';
const ERC20_ABI = [
  'function balanceOf(address) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function transfer(address to, uint256 amount) returns (bool)',
];

let ethers = null;
export async function loadEthers() {
  // ethers v6 has no default export — use the module namespace.
  if (!ethers) ethers = await import('ethers').catch(() => null);
  if (!ethers || typeof ethers.Wallet !== 'function') throw new Error('ethers not installed — run `npm install` first');
  return ethers;
}

function keyFromPassphrase(pass) {
  return scryptSync(pass, 'self-earning-bot-wallet', 32);
}

export async function loadOrCreateWallet(stateDir) {
  const eth = await loadEthers();
  mkdirSync(stateDir, { recursive: true });
  const file = path.join(stateDir, 'wallet.json');
  const pass = process.env.WALLET_PASSPHRASE;
  if (!pass) throw new Error('WALLET_PASSPHRASE is not set — refusing to create an unencrypted wallet');
  if (existsSync(file)) {
    const { iv, tag, data } = JSON.parse(readFileSync(file, 'utf8'));
    const decipher = createDecipheriv('aes-256-gcm', keyFromPassphrase(pass), Buffer.from(iv, 'hex'));
    decipher.setAuthTag(Buffer.from(tag, 'hex'));
    const pk = Buffer.concat([decipher.update(Buffer.from(data, 'hex')), decipher.final()]).toString('utf8');
    return new eth.Wallet(pk);
  }
  const wallet = eth.Wallet.createRandom();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFromPassphrase(pass), iv);
  const enc = Buffer.concat([cipher.update(wallet.privateKey, 'utf8'), cipher.final()]);
  writeFileSync(file, JSON.stringify({ iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), data: enc.toString('hex') }));
  chmodSync(file, 0o600);
  return wallet;
}

export async function getBalances(address) {
  const eth = await loadEthers();
  const provider = new eth.JsonRpcProvider(CONFIG.baseRpcUrl);
  const out = { address };
  try {
    out.eth = eth.formatEther(await provider.getBalance(address));
    for (const [name, addr] of [['USDC', USDC_BASE], ['USDT', USDT_BASE]]) {
      const c = new eth.Contract(addr, ERC20_ABI, provider);
      const [bal, dec] = await Promise.all([c.balanceOf(address), c.decimals()]);
      out[name] = eth.formatUnits(bal, dec);
    }
  } catch (e) { out.error = e.message.slice(0, 200); }
  return out;
}

// Verify an on-chain payment: buyer sends tx hash, we check the receipt
// actually transferred >= amount of the token to our address on Base.
export async function verifyPayment(txHash, expectedAmount, token, toAddress) {
  const eth = await loadEthers();
  const provider = new eth.JsonRpcProvider(CONFIG.baseRpcUrl);
  const receipt = await provider.getTransactionReceipt(txHash);
  if (!receipt || receipt.status !== 1) return { ok: false, reason: 'no successful receipt' };
  const tokenAddr = token === 'USDT' ? USDT_BASE : USDC_BASE;
  const transferTopic = eth.id('Transfer(address,address,uint256)');
  const toTopic = eth.zeroPadValue(toAddress.toLowerCase(), 32);
  let received = 0n;
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() === tokenAddr.toLowerCase() && log.topics[0] === transferTopic && log.topics[2] === toTopic) {
      received += BigInt(log.data);
    }
  }
  const decimals = 6;
  const need = eth.parseUnits(String(expectedAmount), decimals);
  return received >= need
    ? { ok: true, received: eth.formatUnits(received, decimals) }
    : { ok: false, reason: `only ${eth.formatUnits(received, decimals)} ${token} received, need ${expectedAmount}` };
}

// Sign an x402 EIP-3009 TransferWithAuthorization (gasless for the payer;
// a facilitator submits it). Used when the bot PAYS for an API.
export async function signX402Authorization(wallet, { token, to, amount, validAfter = 0, validBefore, nonce }) {
  const eth = await loadEthers();
  const tokenAddr = token === 'USDT' ? USDT_BASE : USDC_BASE;
  const domain = { name: token, version: '2', chainId: CONFIG.chainId, verifyingContract: tokenAddr };
  const types = { TransferWithAuthorization: [
    { name: 'from', type: 'address' }, { name: 'to', type: 'address' },
    { name: 'value', type: 'uint256' }, { name: 'validAfter', type: 'uint256' },
    { name: 'validBefore', type: 'uint256' }, { name: 'nonce', type: 'bytes32' },
  ] };
  const value = {
    from: wallet.address, to, value: eth.parseUnits(String(amount), 6),
    validAfter, validBefore: validBefore || Math.floor(Date.now() / 1000) + 3600,
    nonce: nonce || eth.hexlify(eth.randomBytes(32)),
  };
  const signature = await wallet.signTypedData(domain, types, value);
  return { ...value, value: value.value.toString(), signature };
}
