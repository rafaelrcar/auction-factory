import { SEPOLIA_CHAIN_ID } from "../lib/ethereum.js";

const ICONS = { created: "＋", bid: "↑", ended: "■", withdraw: "↩" };

/** Painel "Atividade recente": eventos recebidos em tempo real. */
export default function ActivityPanel({ items, chainId, onClear }) {
  return (
    <section className="panel activity">
      <div className="panel-head">
        <h2>Atividade recente</h2>
        {items.length > 0 && (
          <button className="btn btn-ghost btn-small" onClick={onClear}>
            Limpar
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <p className="muted">
          Aguardando eventos da blockchain (AuctionCreated, NewBid, BidRefunded, AuctionEnded e outros)...
        </p>
      ) : (
        <ul>
          {items.map((item) => (
            <li key={item.id} className={`activity-${item.type}`}>
              <span className="activity-icon">{ICONS[item.type] ?? "•"}</span>
              <div>
                <p>{item.text}</p>
                <small className="muted">
                  {item.time.toLocaleTimeString("pt-BR")}
                  {item.txHash && chainId === SEPOLIA_CHAIN_ID && (
                    <>
                      {" "}
                      ·{" "}
                      <a href={`https://sepolia.etherscan.io/tx/${item.txHash}`} target="_blank" rel="noreferrer">
                        ver no Etherscan
                      </a>
                    </>
                  )}
                </small>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
