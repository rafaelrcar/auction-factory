import { explorerUrl } from "../lib/ethereum.js";
import { IconActivity, IconArrowUp, IconExternal, IconFlag, IconPlus, IconUndo } from "./Icons.jsx";

const ICONS = {
  created: <IconPlus size={14} />,
  bid: <IconArrowUp size={14} />,
  ended: <IconFlag size={14} />,
  withdraw: <IconUndo size={14} />,
};

/** Painel "Atividade recente": eventos recebidos em tempo real. */
export default function ActivityPanel({ items, chainId, onClear }) {
  return (
    <section className="panel activity">
      <div className="panel-head">
        <h2>
          <span className="live-dot" title="Escutando eventos em tempo real" />
          Atividade recente
        </h2>
        {items.length > 0 && (
          <button className="btn btn-ghost btn-small" onClick={onClear}>
            Limpar
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="activity-empty">
          <IconActivity size={22} />
          <p>Aguardando eventos da blockchain.</p>
          <small>AuctionCreated, NewBid, BidRefunded, AuctionEnded e outros aparecem aqui em tempo real.</small>
        </div>
      ) : (
        <ul className="timeline">
          {items.map((item) => {
            const link = explorerUrl(chainId, "tx", item.txHash);
            return (
              <li key={item.id} className={`activity-${item.type}`}>
                <span className="activity-icon">{ICONS[item.type] ?? <IconActivity size={14} />}</span>
                <div>
                  <p>{item.text}</p>
                  <small>
                    {item.time.toLocaleTimeString("pt-BR")}
                    {link && (
                      <>
                        {" · "}
                        <a href={link} target="_blank" rel="noreferrer">
                          Etherscan <IconExternal size={11} />
                        </a>
                      </>
                    )}
                  </small>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
