import {
  DEPLOY_CHAIN_ID,
  isSupportedChain,
  networkName,
  shortAddress,
} from "../lib/ethereum.js";
import Avatar from "./Avatar.jsx";
import { IconGavel, IconWallet } from "./Icons.jsx";

/** Cabeçalho: conexão com a MetaMask, conta e rede atual. */
export default function Header({ account, chainId, hasWallet, onConnect, onSwitch }) {
  const unsupported = chainId !== null && !isSupportedChain(chainId);
  const wrongDeploy = chainId !== null && !unsupported && chainId !== DEPLOY_CHAIN_ID;
  const warn = unsupported || wrongDeploy;

  return (
    <header className="header">
      <div className="header-inner">
        <div className="brand">
          <span className="logo">
            <IconGavel size={20} />
          </span>
          <div>
            <h1>Leilões Descentralizados</h1>
            <p>Contract Factory na Ethereum</p>
          </div>
        </div>

        <div className="wallet">
          {chainId !== null && (
            <span className={`pill ${warn ? "pill-warn" : "pill-ok"}`}>
              <span className="pill-dot" />
              {networkName(chainId)}
            </span>
          )}
          {account ? (
            <span className="pill pill-account" title={account}>
              <Avatar address={account} size={20} />
              {shortAddress(account)}
            </span>
          ) : (
            <button className="btn btn-primary" onClick={onConnect} disabled={!hasWallet}>
              <IconWallet size={16} />
              Conectar MetaMask
            </button>
          )}
        </div>
      </div>

      {warn && (
        <div className="network-warning">
          <span>
            {unsupported
              ? "Rede não suportada: use Sepolia ou Hardhat Local."
              : `O contrato foi implantado na rede ${networkName(DEPLOY_CHAIN_ID)}.`}
          </span>
          <button className="btn btn-small btn-light" onClick={onSwitch}>
            Trocar para {networkName(DEPLOY_CHAIN_ID)}
          </button>
        </div>
      )}
    </header>
  );
}
