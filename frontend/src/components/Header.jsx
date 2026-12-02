import {
  DEPLOY_CHAIN_ID,
  isSupportedChain,
  networkName,
  shortAddress,
} from "../lib/ethereum.js";
import Avatar from "./Avatar.jsx";
import Logo from "./Logo.jsx";
import { IconWallet } from "./Icons.jsx";

/** Topo da faixa azul: logo, rede atual e conexão com a MetaMask. */
export default function Header({ account, chainId, hasWallet, onConnect, onSwitch }) {
  const unsupported = chainId !== null && !isSupportedChain(chainId);
  const wrongDeploy = chainId !== null && !unsupported && chainId !== DEPLOY_CHAIN_ID;
  const warn = unsupported || wrongDeploy;

  return (
    <>
      <div className="hero-top">
        <Logo />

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
    </>
  );
}
