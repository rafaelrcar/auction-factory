import { useEffect, useState } from "react";
import { ZeroAddress } from "ethers";
import { formatCountdown, formatEth, sameAddress, shortAddress } from "../lib/ethereum.js";

const STATUS_LABEL = {
  active: "Ativo",
  expired: "Vencido, sem encerrar",
  ended: "Encerrado",
};

/** Card de um leilão com as ações disponíveis para a conta conectada. */
export default function AuctionCard({ auction, status, now, account, pending, pulse, onBid, onWithdraw, onEnd }) {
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
      <div className="card-head">
        <h3>{auction.itemName}</h3>
        <span className={`status status-${status}`}>{STATUS_LABEL[status]}</span>
      </div>

      {auction.itemDescription && <p className="desc">{auction.itemDescription}</p>}

      <dl className="facts">
        <div>
          <dt>Vendedor</dt>
          <dd title={auction.seller}>
            {shortAddress(auction.seller)}
            {isSeller && <em> (você)</em>}
          </dd>
        </div>
        <div>
          <dt>Lance mínimo</dt>
          <dd>{formatEth(auction.minBid)} ETH</dd>
        </div>
        <div>
          <dt>Maior lance</dt>
          <dd className="highlight">{hasBids ? `${formatEth(auction.highestBid)} ETH` : "Sem lances"}</dd>
        </div>
        <div>
          <dt>Maior licitante</dt>
          <dd title={auction.highestBidder}>
            {hasBids ? shortAddress(auction.highestBidder) : "-"}
            {isLeader && <em> (você)</em>}
          </dd>
        </div>
        <div className="full">
          <dt>{status === "active" ? "Termina em" : "Terminou em"}</dt>
          <dd>
            {status === "active" ? <strong className="countdown">{formatCountdown(remaining)}</strong> : null}{" "}
            <span className="muted">{new Date(auction.endTime * 1000).toLocaleString("pt-BR")}</span>
          </dd>
        </div>
      </dl>

      <div className="actions">
        {status === "active" && !isSeller && (
          <form className="bid-form" onSubmit={submitBid}>
            <input
              type="number"
              min="0"
              step="any"
              placeholder={`${formatEth(suggested)} ETH`}
              value={bidValue}
              onChange={(e) => setBidValue(e.target.value)}
              aria-label="Valor do lance em ETH"
            />
            <button className="btn btn-primary" type="submit" disabled={busy !== null}>
              {busy === "bid" ? "Enviando..." : "Dar lance"}
            </button>
          </form>
        )}

        {pending > 0n && (
          <button
            className="btn btn-secondary"
            onClick={() => run("withdraw", () => onWithdraw(auction.address))}
            disabled={busy !== null}
          >
            {busy === "withdraw" ? "Retirando..." : `Retirar lance (${formatEth(pending)} ETH)`}
          </button>
        )}

        {/* O contrato permite ao vendedor encerrar após o prazo, ou antes dele se não houver lances */}
        {isSeller && (status === "expired" || (status === "active" && !hasBids)) && (
          <button
            className="btn btn-warning"
            onClick={() => run("end", () => onEnd(auction.address))}
            disabled={busy !== null}
            title={status === "active" ? "Sem lances: o vendedor pode encerrar antes do prazo" : undefined}
          >
            {busy === "end" ? "Encerrando..." : status === "active" ? "Encerrar agora (sem lances)" : "Encerrar"}
          </button>
        )}

        {/* Explica por que uma ação não está disponível */}
        {status === "active" && isSeller && (
          <p className="hint">
            {hasBids
              ? "Você é o vendedor: não pode dar lances e só pode encerrar após o prazo."
              : "Você é o vendedor: não pode dar lances no próprio leilão."}
          </p>
        )}
        {status === "expired" && !isSeller && (
          <p className="hint">
            Prazo encerrado. Somente o vendedor pode encerrar este leilão, ou qualquer pessoa pelo
            botão "Encerrar leilões vencidos".
          </p>
        )}
        {status === "active" && !account && (
          <p className="hint">Conecte a MetaMask para dar lances.</p>
        )}

        {status === "ended" && (
          <p className="result">
            {hasBids
              ? `Vencedor: ${shortAddress(auction.highestBidder)} com ${formatEth(auction.highestBid)} ETH`
              : "Encerrado sem lances"}
          </p>
        )}
      </div>

      <p className="address" title={auction.address}>
        Contrato: {shortAddress(auction.address)}
      </p>
    </article>
  );
}
