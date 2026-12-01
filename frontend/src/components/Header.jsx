import {
  DEPLOY_CHAIN_ID,
  isSupportedChain,
  networkName,
  shortAddress,
} from "../lib/ethereum.js";

/** Cabeçalho: conexão com a MetaMask, conta e rede atual. */
export default function Header({ account, chainId, hasWallet, onConnect, onSwitch }) {
  const unsupported = chainId !== null && !isSupportedChain(chainId);
  const wrongDeploy = chainId !== null && !unsupported && chainId !== DEPLOY_CHAIN_ID;

  return (
    <header className="header">
      <div className="header-inner">
        <div className="brand">
          <span className="logo">⚖</span>
          <div>
            <h1>Leilões Descentralizados</h1>
            <p>Contract Factory na Ethereum</p>
          </div>
        </div>

        <div className="wallet">
          {chainId !== null && (
            <span className={`badge ${unsupported || wrongDeploy ? "badge-warn" : "badge-ok"}`}>
              {networkName(chainId)}
            </span>
          )}
          {account ? (
            <span className="badge badge-account" title={account}>
              {shortAddress(account)}
            </span>
          ) : (
            <button className="btn btn-primary" onClick={onConnect} disabled={!hasWallet}>
              Conectar MetaMask
            </button>
          )}
        </div>
      </div>

      {(unsupported || wrongDeploy) && (
        <div className="network-warning">
          <span>
            {unsupported
              ? "Rede não suportada: use Sepolia ou Hardhat Local."
              : `O contrato foi implantado na rede ${networkName(DEPLOY_CHAIN_ID)}.`}
          </span>
          <button className="btn btn-small" onClick={onSwitch}>
            Trocar para {networkName(DEPLOY_CHAIN_ID)}
          </button>
        </div>
      )}
    </header>
  );
}
