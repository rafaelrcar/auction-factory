// Utilitários de acesso à blockchain (ethers v6 + MetaMask)
import { BrowserProvider, Contract, formatEther } from "ethers";
import contractAddress from "../contracts/contract-address.json";
import FactoryArtifact from "../contracts/AuctionFactory.json";
import AuctionArtifact from "../contracts/Auction.json";

export const FACTORY_ADDRESS = contractAddress.AuctionFactory;
export const DEPLOY_CHAIN_ID = contractAddress.chainId ?? 11155111;
// Bloco em que a factory foi implantada: ponto de partida para buscar eventos antigos
export const DEPLOY_BLOCK = contractAddress.deployBlock ?? 0;
export const FACTORY_ABI = FactoryArtifact.abi;
export const AUCTION_ABI = AuctionArtifact.abi;

export const SEPOLIA_CHAIN_ID = 11155111;
export const LOCAL_CHAIN_ID = 31337;

export const NETWORKS = {
  [SEPOLIA_CHAIN_ID]: {
    name: "Sepolia",
    params: {
      chainId: "0xaa36a7",
      chainName: "Sepolia",
      nativeCurrency: { name: "Sepolia ETH", symbol: "ETH", decimals: 18 },
      rpcUrls: ["https://rpc.sepolia.org"],
      blockExplorerUrls: ["https://sepolia.etherscan.io"],
    },
  },
  [LOCAL_CHAIN_ID]: {
    name: "Hardhat Local",
    params: {
      chainId: "0x7a69",
      chainName: "Hardhat Local",
      nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
      rpcUrls: ["http://127.0.0.1:8545"],
    },
  },
};

/** Link do Etherscan para um endereço ou transação (apenas Sepolia). */
export function explorerUrl(chainId, type, value) {
  if (chainId !== SEPOLIA_CHAIN_ID || !value) return null;
  return `https://sepolia.etherscan.io/${type}/${value}`;
}

export function networkName(chainId) {
  return NETWORKS[chainId]?.name ?? `Rede desconhecida (${chainId})`;
}

export function isSupportedChain(chainId) {
  return chainId === SEPOLIA_CHAIN_ID || chainId === LOCAL_CHAIN_ID;
}

/**
 * Cria o provider da MetaMask. Usamos polling para os eventos: é mais robusto
 * que filtros (eth_newFilter), que a MetaMask/Hardhat às vezes descartam.
 */
export function createProvider() {
  return new BrowserProvider(window.ethereum, "any", {
    polling: true,
    pollingInterval: 2000,
  });
}

export function getFactory(runner) {
  return new Contract(FACTORY_ADDRESS, FACTORY_ABI, runner);
}

export function getAuction(address, runner) {
  return new Contract(address, AUCTION_ABI, runner);
}

/** Pede à MetaMask para trocar de rede (adicionando-a, se necessário). */
export async function switchNetwork(chainId) {
  const net = NETWORKS[chainId];
  try {
    await window.ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: net.params.chainId }],
    });
  } catch (err) {
    // 4902: rede ainda não cadastrada na MetaMask
    if (err?.code === 4902 || err?.data?.originalError?.code === 4902) {
      await window.ethereum.request({
        method: "wallet_addEthereumChain",
        params: [net.params],
      });
    } else {
      throw err;
    }
  }
}

/** Converte a struct AuctionInfo (Result do ethers) em objeto JS simples. */
export function parseInfo(info) {
  return {
    address: info.auctionAddress,
    seller: info.seller,
    itemName: info.itemName,
    itemDescription: info.itemDescription,
    minBid: info.minBid,
    endTime: Number(info.endTime),
    highestBidder: info.highestBidder,
    highestBid: info.highestBid,
    ended: info.ended,
  };
}

export function shortAddress(addr) {
  if (!addr) return "";
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

export function formatEth(wei) {
  // Remove zeros desnecessários: 0.050000 -> 0.05
  const s = formatEther(wei);
  return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
}

export function sameAddress(a, b) {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase();
}

/** Formata o tempo restante (em segundos) como "1d 02h 03m 04s". */
export function formatCountdown(seconds) {
  if (seconds <= 0) return "0s";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const pad = (n) => String(n).padStart(2, "0");
  if (d > 0) return `${d}d ${pad(h)}h ${pad(m)}m`;
  if (h > 0) return `${h}h ${pad(m)}m ${pad(s)}s`;
  return `${m}m ${pad(s)}s`;
}

/**
 * Extrai uma mensagem legível de erros do ethers/MetaMask,
 * priorizando a mensagem do require() do contrato.
 */
export function parseError(err) {
  if (!err) return "Erro desconhecido";

  if (
    err.code === "ACTION_REJECTED" ||
    err.code === 4001 ||
    err.info?.error?.code === 4001
  ) {
    return "Transação rejeitada na MetaMask.";
  }

  const allText = collectMessages(err).join(" | ");

  if (err.code === "INSUFFICIENT_FUNDS" || /insufficient funds/i.test(allText)) {
    return "Saldo insuficiente nesta rede para pagar o valor e o gás.";
  }

  // 1) reason já decodificado pelo ethers
  if (err.reason && typeof err.reason === "string") {
    return err.reason;
  }

  // 2) procura o texto do require em mensagens aninhadas
  const candidates = collectMessages(err);

  const patterns = [
    /reverted with reason string '([^']+)'/,
    /execution reverted: "?([^"\n]+)"?/,
    /reverted: "?([^"\n]+)"?/,
  ];
  for (const text of candidates) {
    for (const p of patterns) {
      const match = text.match(p);
      if (match) return match[1].trim();
    }
  }

  // A transação entrou no bloco mas foi revertida, sem motivo informado
  if (candidates.some((m) => /transaction execution reverted/i.test(m))) {
    return "A transação foi revertida na blockchain (pode ter faltado gás ou o estado do leilão mudou). Atualize e tente novamente.";
  }

  // Mensagem genérica do ethers quando não entende a resposta da carteira
  const useful = candidates.find(
    (m) => !/could not coalesce|Internal JSON-RPC error/i.test(m)
  );
  return useful ?? "Falha na transação. Verifique a rede e o saldo da conta.";
}

/** Coleta todas as mensagens de texto dentro de um erro (que pode ser aninhado). */
function collectMessages(err, depth = 0, out = []) {
  if (!err || depth > 5) return out;
  if (typeof err === "string") {
    out.push(err);
    return out;
  }
  if (typeof err !== "object") return out;
  for (const key of ["reason", "shortMessage", "message"]) {
    if (typeof err[key] === "string") out.push(err[key]);
  }
  for (const key of ["data", "error", "info", "originalError", "cause"]) {
    if (err[key] && typeof err[key] === "object") collectMessages(err[key], depth + 1, out);
  }
  return out;
}
