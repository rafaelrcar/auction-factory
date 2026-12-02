import { useEffect, useState } from "react";
import { ZeroAddress } from "ethers";
import {
  DEPLOY_CHAIN_ID,
  explorerUrl,
  formatCountdown,
  formatEth,
  sameAddress,
  shortAddress,
} from "../lib/ethereum.js";
import Avatar, { addressGradient } from "./Avatar.jsx";
import { IconClock, IconExternal, IconFlag, IconInfo, IconTrophy, IconUndo } from "./Icons.jsx";

const STATUS_LABEL = {
  active: "Ativo",
  expired: "Vencido, sem encerrar",
  ended: "Encerrado",
};

/** Card de um leilão com as ações disponíveis para a conta conectada. */
export default function AuctionCard({ auction, status, now, account, pending, didBid, pulse, onBid, onWithdraw, onEnd }) {
  const [bidValue, setBidValue] = useState("");
  const [busy, setBusy] = useState(null); // ação em andamento
  const [flash, setFlash] = useState(false);

  // Destaca o card quando um evento o atualiza
  useEffect(() => {
    if (!pulse) return;
    setFlash(true);
    const id = setTimeout(() => setFlash(false), 1500);
    return () => clearTimeout(id);
  }, [pulse]);

  const isSeller = sameAddress(account, auction.seller);
  const isLeader = sameAddress(account, auction.highestBidder);
  const hasBids = auction.highestBidder !== ZeroAddress;
  const remaining = auction.endTime - now;
  const urgent = status === "active" && remaining <= 60;
  const contractLink = explorerUrl(DEPLOY_CHAIN_ID, "address", auction.address);

  // Situação da conta conectada neste leilão (só para quem deu lance)
  let myStatus = null;
  if (isLeader) {
    myStatus = status === "active"
      ? { text: "Você está vencendo", kind: "leading" }
      : { text: "Você venceu", kind: "won" };
  } else if (didBid) {
    myStatus = status === "active"
      ? { text: "Seu lance foi superado", kind: "outbid" }
      : { text: "Você não venceu", kind: "lost" };
  }

  // Sugestão de próximo lance: o mínimo ou um pouco acima do maior lance
  const suggested = hasBids ? (auction.highestBid * 110n) / 100n : auction.minBid;

  const run = async (action, fn) => {
    setBusy(action);
    const ok = await fn();
    setBusy(null);
    return ok;
  };

  const submitBid = async (e) => {
    e.preventDefault();
    const value = bidValue || formatEth(suggested);
    const ok = await run("bid", () => onBid(auction.address, value));
    if (ok) setBidValue("");
  };

  return (
    <article className={`card card-${status} ${flash ? "card-flash" : ""}`}>
      {/* Capa gerada a partir do endereço do contrato do leilão */}
      <div className="card-cover" style={{ background: addressGradient(auction.address, 140) }}>
        <span className="cover-initial">{auction.itemName.trim().charAt(0).toUpperCase()}</span>
        <span className={`status status-${status}`}>
          <span className="status-dot" />
          {STATUS_LABEL[status]}
        </span>
        {status === "active" && (
          <span className={`countdown-chip ${urgent ? "countdown-urgent" : ""}`}>
            <IconClock size={14} />
            {formatCountdown(remaining)}
          </span>
        )}
      </div>

      <div className="card-body">
        <div>
          {myStatus && (
            <span className={`my-status my-status-${myStatus.kind}`}>
              {myStatus.kind === "won" && <IconTrophy size={13} />}
              {myStatus.text}
            </span>
          )}
          <h3 className="card-title" title={auction.itemName}>
            {auction.itemName}
          </h3>
          {auction.itemDescription && <p className="desc">{auction.itemDescription}</p>}
        </div>

        <div className="price-row">
          <div>
            <span className="label">{status === "ended" && hasBids ? "Lance vencedor" : "Maior lance"}</span>
            {hasBids ? (
              <strong className="price">
                {formatEth(auction.highestBid)} <small>ETH</small>
              </strong>
            ) : (
              <strong className="price price-empty">Sem lances</strong>
            )}
          </div>
          <div className="price-min">
            <span className="label">Lance mínimo</span>
            <span>{formatEth(auction.minBid)} ETH</span>
          </div>
        </div>

        <dl className="people">
          <div>
            <dt>Vendedor</dt>
            <dd title={auction.seller}>
              <Avatar address={auction.seller} size={18} />
              <span className="mono">{shortAddress(auction.seller)}</span>
              {isSeller && <span className="you">você</span>}
            </dd>
          </div>
          <div>
            <dt>{status === "ended" ? "Vencedor" : "Liderando"}</dt>
            <dd title={hasBids ? auction.highestBidder : undefined}>
              {hasBids ? (
                <>
                  <Avatar address={auction.highestBidder} size={18} />
                  <span className="mono">{shortAddress(auction.highestBidder)}</span>
                  {isLeader && <span className="you">você</span>}
                </>
              ) : (
                <span className="muted">{status === "ended" ? "Sem vencedor" : "Ninguém ainda"}</span>
              )}
            </dd>
          </div>
        </dl>

        <p className="end-date">
          {status === "active" ? "Termina em " : "Terminou em "}
          {new Date(auction.endTime * 1000).toLocaleString("pt-BR", {
            dateStyle: "short",
            timeStyle: "short",
          })}
        </p>

        <div className="actions">
          {status === "active" && !isSeller && (
            <form className="bid-form" onSubmit={submitBid}>
              <div className="input-affix">
                <input
                  type="number"
                  min="0"
                  step="any"
                  placeholder={formatEth(suggested)}
                  value={bidValue}
                  onChange={(e) => setBidValue(e.target.value)}
                  aria-label="Valor do lance em ETH"
                />
                <span>ETH</span>
              </div>
              <button className="btn btn-primary" type="submit" disabled={busy !== null}>
                {busy === "bid" ? "Enviando..." : "Dar lance"}
              </button>
            </form>
          )}

          {pending > 0n && (
            <button
              className="btn btn-secondary btn-block"
              onClick={() => run("withdraw", () => onWithdraw(auction.address))}
              disabled={busy !== null}
            >
              <IconUndo size={16} />
              {busy === "withdraw" ? "Retirando..." : `Retirar lance (${formatEth(pending)} ETH)`}
            </button>
          )}

          {/* O contrato permite ao vendedor encerrar após o prazo, ou antes dele se não houver lances */}
          {isSeller && (status === "expired" || (status === "active" && !hasBids)) && (
            <button
              className="btn btn-warning btn-block"
              onClick={() => run("end", () => onEnd(auction.address))}
              disabled={busy !== null}
              title={status === "active" ? "Sem lances: o vendedor pode encerrar antes do prazo" : undefined}
            >
              <IconFlag size={16} />
              {busy === "end" ? "Encerrando..." : status === "active" ? "Encerrar agora (sem lances)" : "Encerrar e receber"}
            </button>
          )}

          {/* Explica por que uma ação não está disponível */}
          {status === "active" && isSeller && (
            <p className="hint">
              <IconInfo size={15} />
              {hasBids
                ? "Você é o vendedor: não pode dar lances e só pode encerrar após o prazo."
                : "Você é o vendedor: não pode dar lances no próprio leilão."}
            </p>
          )}
          {status === "expired" && !isSeller && (
            <p className="hint">
              <IconInfo size={15} />
              Prazo encerrado. O vendedor pode encerrar, ou qualquer pessoa pelo botão "Encerrar vencidos".
            </p>
          )}
          {status === "active" && !account && (
            <p className="hint">
              <IconInfo size={15} />
              Conecte a MetaMask para dar lances.
            </p>
          )}

          {status === "ended" && (
            <p className="result">
              <IconTrophy size={16} />
              {hasBids
                ? `Arrematado por ${shortAddress(auction.highestBidder)}`
                : "Encerrado sem lances"}
            </p>
          )}
        </div>
      </div>

      <footer className="card-footer">
        <span className="mono" title={auction.address}>
          Contrato {shortAddress(auction.address)}
        </span>
        {contractLink && (
          <a href={contractLink} target="_blank" rel="noreferrer">
            Etherscan <IconExternal size={13} />
          </a>
        )}
      </footer>
    </article>
  );
}
