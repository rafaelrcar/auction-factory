import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Interface, dataSlice, getAddress, parseEther } from "ethers";
import Header from "./components/Header.jsx";
import CreateAuctionForm from "./components/CreateAuctionForm.jsx";
import AuctionCard from "./components/AuctionCard.jsx";
import ActivityPanel from "./components/ActivityPanel.jsx";
import Toasts from "./components/Toasts.jsx";
import { IconExternal, IconFlag, IconGavel, IconRefresh } from "./components/Icons.jsx";
import { LogoMark } from "./components/Logo.jsx";
import {
  AUCTION_ABI,
  DEPLOY_BLOCK,
  DEPLOY_CHAIN_ID,
  FACTORY_ADDRESS,
  createProvider,
  explorerUrl,
  formatEth,
  getAuction,
  getFactory,
  networkName,
  parseError,
  parseInfo,
  sameAddress,
  shortAddress,
  switchNetwork,
} from "./lib/ethereum.js";

const FILTERS = {
  all: "Todos",
  active: "Ativos",
  expired: "Vencidos",
  ended: "Encerrados",
};

const TABS = {
  all: "Todos os leilões",
  bids: "Meus lances",
  mine: "Meus leilões",
};

// Tópico do evento NewBid, usado para buscar o histórico de lances da conta
const NEW_BID_TOPIC = new Interface(AUCTION_ABI).getEvent("NewBid").topicHash;

export default function App() {
  const hasWallet = typeof window !== "undefined" && !!window.ethereum;
  const [provider] = useState(() => (hasWallet ? createProvider() : null));

  const [account, setAccount] = useState(null);
  const [chainId, setChainId] = useState(null);
  const [factoryOk, setFactoryOk] = useState(null); // null = verificando
  const [auctions, setAuctions] = useState([]);
  const [pending, setPending] = useState({}); // endereço do leilão -> bigint
  const [activity, setActivity] = useState([]);
  const [toasts, setToasts] = useState([]);
  const [pulses, setPulses] = useState({}); // destaque visual de cards atualizados
  const [loading, setLoading] = useState(false);
  const [endingExpired, setEndingExpired] = useState(false);
  const [filter, setFilter] = useState("all");
  const [tab, setTab] = useState("all");
  const [bidLog, setBidLog] = useState([]); // todos os lances (eventos NewBid) da factory atual

  /** Junta lances novos ao histórico, sem duplicar o mesmo evento. */
  const mergeBids = useCallback((items) => {
    setBidLog((prev) => {
      const keys = new Set(prev.map((b) => b.key));
      const fresh = items.filter((b) => !keys.has(b.key));
      return fresh.length ? [...prev, ...fresh] : prev;
    });
  }, []);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));

  // Refs para que os handlers de eventos sempre vejam o estado mais recente
  const accountRef = useRef(account);
  const auctionsRef = useRef(auctions);
  const seenEvents = useRef(new Set());
  accountRef.current = account;
  auctionsRef.current = auctions;

  const ready = !!provider && chainId === DEPLOY_CHAIN_ID && factoryOk === true;

  // Relógio para a contagem regressiva
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);

  // ------------------------------------------------------------------
  // Toasts e painel de atividade
  // ------------------------------------------------------------------
  const pushToast = useCallback((text, kind = "info") => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  const pushActivity = useCallback((entry) => {
    setActivity((a) =>
      [{ id: `${Date.now()}-${Math.random()}`, time: new Date(), ...entry }, ...a].slice(0, 50)
    );
  }, []);

  const pulse = useCallback((address) => {
    const key = address.toLowerCase();
    setPulses((p) => ({ ...p, [key]: (p[key] ?? 0) + 1 }));
  }, []);

  // ------------------------------------------------------------------
  // Carteira e rede
  // ------------------------------------------------------------------
  useEffect(() => {
    if (!hasWallet) return;
    const eth = window.ethereum;

    // Restaura a conexão sem abrir popup
    eth.request({ method: "eth_accounts" }).then((accs) => setAccount(accs[0] ?? null));
    eth.request({ method: "eth_chainId" }).then((id) => setChainId(Number(id)));

    const onAccounts = (accs) => setAccount(accs[0] ?? null);
    // Recomendação da MetaMask: recarregar a página ao trocar de rede
    const onChain = () => window.location.reload();
    eth.on?.("accountsChanged", onAccounts);
    eth.on?.("chainChanged", onChain);
    return () => {
      eth.removeListener?.("accountsChanged", onAccounts);
      eth.removeListener?.("chainChanged", onChain);
    };
  }, [hasWallet]);

  const connect = useCallback(async () => {
    if (!hasWallet) {
      pushToast("MetaMask não encontrada. Instale a extensão para continuar.", "error");
      return null;
    }
    try {
      const accs = await window.ethereum.request({ method: "eth_requestAccounts" });
      setAccount(accs[0] ?? null);
      return accs[0] ?? null;
    } catch (err) {
      pushToast(parseError(err), "error");
      return null;
    }
  }, [hasWallet, pushToast]);

  const handleSwitch = useCallback(async () => {
    try {
      await switchNetwork(DEPLOY_CHAIN_ID);
    } catch (err) {
      pushToast(parseError(err), "error");
    }
  }, [pushToast]);

  // Verifica se a factory existe na rede atual
  useEffect(() => {
    if (!provider || chainId === null) return;
    if (chainId !== DEPLOY_CHAIN_ID) {
      setFactoryOk(false);
      return;
    }
    let cancelled = false;
    provider
      .getCode(FACTORY_ADDRESS)
      .then((code) => !cancelled && setFactoryOk(code !== "0x"))
      .catch(() => !cancelled && setFactoryOk(false));
    return () => {
      cancelled = true;
    };
  }, [provider, chainId]);

  // ------------------------------------------------------------------
  // Leitura de dados (factory -> getAllAuctionsInfo / getAuctionInfo)
  // ------------------------------------------------------------------
  const loadAuctions = useCallback(async () => {
    if (!ready) return;
    setLoading(true);
    try {
      const infos = await getFactory(provider).getAllAuctionsInfo();
      setAuctions(infos.map(parseInfo));
    } catch (err) {
      pushToast(`Erro ao carregar leilões: ${parseError(err)}`, "error");
    } finally {
      setLoading(false);
    }
  }, [ready, provider, pushToast]);

  const refreshPending = useCallback(
    async (address) => {
      const acc = accountRef.current;
      if (!provider || !acc) return;
      try {
        const value = await getAuction(address, provider).pendingReturns(acc);
        setPending((p) => ({ ...p, [address.toLowerCase()]: value }));
      } catch {
        /* ignora: o card simplesmente não mostra o botão */
      }
    },
    [provider]
  );

  // Atualiza um único card, consultando o leilão através da factory
  const refreshAuction = useCallback(
    async (address) => {
      if (!provider) return;
      try {
        const info = parseInfo(await getFactory(provider).getAuctionInfo(address));
        setAuctions((list) => {
          const exists = list.some((a) => sameAddress(a.address, address));
          return exists
            ? list.map((a) => (sameAddress(a.address, address) ? info : a))
            : [...list, info];
        });
        refreshPending(address);
      } catch (err) {
        console.error(err);
      }
    },
    [provider, refreshPending]
  );

  useEffect(() => {
    loadAuctions();
  }, [loadAuctions]);

  // Recarrega os saldos pendentes ao trocar de conta ou de lista
  const auctionKey = useMemo(() => auctions.map((a) => a.address).join(","), [auctions]);
  useEffect(() => {
    setPending({});
    if (!account) return;
    auctionKey
      .split(",")
      .filter(Boolean)
      .forEach((addr) => refreshPending(addr));
  }, [account, auctionKey, refreshPending]);

  // Histórico de lances: o contrato guarda só o MAIOR lance de cada leilão, então
  // lemos na blockchain todos os eventos NewBid emitidos desde o deploy da factory.
  // Serve para o volume total, o número de lances e a aba "Meus lances".
  useEffect(() => {
    if (!ready || !auctionKey) return;
    let cancelled = false;
    provider
      .getLogs({
        address: auctionKey.split(","),
        topics: [NEW_BID_TOPIC],
        fromBlock: DEPLOY_BLOCK,
        toBlock: "latest",
      })
      .then((logs) => {
        if (cancelled) return;
        mergeBids(
          logs.map((log) => ({
            key: `${log.transactionHash}-${log.index}`,
            auction: log.address.toLowerCase(),
            bidder: getAddress(dataSlice(log.topics[1], 12)), // bidder é indexed
            amount: BigInt(log.data), // amount é o único campo não indexado
          }))
        );
      })
      .catch((err) => console.warn("Não foi possível buscar o histórico de lances:", err));
    return () => {
      cancelled = true;
    };
  }, [ready, provider, auctionKey, mergeBids]);

  // Leilões em que a conta conectada deu lance
  const myBids = useMemo(
    () => new Set(bidLog.filter((b) => sameAddress(b.bidder, account)).map((b) => b.auction)),
    [bidLog, account]
  );

  const nameOf = (address) =>
    auctionsRef.current.find((a) => sameAddress(a.address, address))?.itemName ??
    shortAddress(address);

  /** Evita processar o mesmo log duas vezes (ex.: reinscrição de listeners). */
  const isNewEvent = (payload) => {
    const log = payload?.log;
    if (!log) return true;
    const key = `${log.transactionHash}-${log.index}`;
    if (seenEvents.current.has(key)) return false;
    seenEvents.current.add(key);
    return true;
  };

  // ------------------------------------------------------------------
  // Captura de eventos da FACTORY: AuctionCreated e ExpiredAuctionsEnded
  // ------------------------------------------------------------------
  useEffect(() => {
    if (!ready) return;
    const factory = getFactory(provider);

    const onCreated = (auction, seller, itemName, endTime, payload) => {
      if (!isNewEvent(payload)) return;
      refreshAuction(auction);
      pulse(auction);
      const text = `Novo leilão criado: "${itemName}" por ${shortAddress(seller)}`;
      pushActivity({ type: "created", text, txHash: payload?.log?.transactionHash });
      pushToast(text, "success");
    };

    const onExpiredEnded = (count, payload) => {
      if (!isNewEvent(payload)) return;
      const text = `Encerramento em lote: ${count} leilão(ões) vencido(s) encerrado(s)`;
      pushActivity({ type: "ended", text, txHash: payload?.log?.transactionHash });
      pushToast(text, "info");
    };

    factory.on("AuctionCreated", onCreated);
    factory.on("ExpiredAuctionsEnded", onExpiredEnded);
    return () => {
      // Remove os listeners ao desmontar / trocar de rede
      factory.off("AuctionCreated", onCreated);
      factory.off("ExpiredAuctionsEnded", onExpiredEnded);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, provider, refreshAuction, pushActivity, pushToast, pulse]);

  // ------------------------------------------------------------------
  // Captura de eventos de CADA AUCTION: NewBid, AuctionEnded, Withdrawal
  // ------------------------------------------------------------------
  useEffect(() => {
    if (!ready || !auctionKey) return;
    const contracts = auctionKey.split(",").map((address) => {
      const auction = getAuction(address, provider);

      const onNewBid = (bidder, amount, payload) => {
        if (!isNewEvent(payload)) return;
        refreshAuction(address);
        pulse(address);
        // Entra no histórico na hora: atualiza volume, contagem e "Meus lances"
        const log = payload?.log;
        if (log) {
          mergeBids([
            { key: `${log.transactionHash}-${log.index}`, auction: address.toLowerCase(), bidder, amount },
          ]);
        }
        const text = `Novo lance de ${formatEth(amount)} ETH no leilão "${nameOf(address)}"`;
        pushActivity({
          type: "bid",
          text: `${text} por ${shortAddress(bidder)}`,
          txHash: payload?.log?.transactionHash,
        });
        pushToast(text, "info");
      };

      const onEnded = (winner, amount, payload) => {
        if (!isNewEvent(payload)) return;
        refreshAuction(address);
        pulse(address);
        const text =
          amount > 0n
            ? `Leilão "${nameOf(address)}" encerrado: ${shortAddress(winner)} venceu com ${formatEth(amount)} ETH`
            : `Leilão "${nameOf(address)}" encerrado sem lances`;
        pushActivity({ type: "ended", text, txHash: payload?.log?.transactionHash });
        pushToast(text, "success");
      };

      // Lance superado devolvido automaticamente na mesma transação do novo lance
      const onRefunded = (bidder, amount, payload) => {
        if (!isNewEvent(payload)) return;
        const mine = sameAddress(bidder, accountRef.current);
        pushActivity({
          type: "withdraw",
          text: `Lance de ${formatEth(amount)} ETH devolvido automaticamente a ${shortAddress(bidder)} ("${nameOf(address)}")`,
          txHash: payload?.log?.transactionHash,
        });
        if (mine) {
          pushToast(
            `Seu lance de ${formatEth(amount)} ETH em "${nameOf(address)}" foi superado e devolvido automaticamente.`,
            "success"
          );
        }
      };

      // Devolução automática falhou: valor ficou disponível para "Retirar lance"
      const onRefundPending = (bidder, amount, payload) => {
        if (!isNewEvent(payload)) return;
        refreshPending(address);
        pushActivity({
          type: "withdraw",
          text: `Devolução automática de ${formatEth(amount)} ETH para ${shortAddress(bidder)} falhou: valor disponível para retirada`,
          txHash: payload?.log?.transactionHash,
        });
        if (sameAddress(bidder, accountRef.current)) {
          pushToast(`Seu lance de ${formatEth(amount)} ETH não pôde ser devolvido automaticamente. Use "Retirar lance".`, "info");
        }
      };

      const onWithdrawal = (bidder, amount, payload) => {
        if (!isNewEvent(payload)) return;
        refreshPending(address);
        const text = `${shortAddress(bidder)} retirou ${formatEth(amount)} ETH do leilão "${nameOf(address)}"`;
        pushActivity({ type: "withdraw", text, txHash: payload?.log?.transactionHash });
        if (sameAddress(bidder, accountRef.current)) pushToast(text, "success");
      };

      auction.on("NewBid", onNewBid);
      auction.on("AuctionEnded", onEnded);
      auction.on("Withdrawal", onWithdrawal);
      auction.on("BidRefunded", onRefunded);
      auction.on("RefundPending", onRefundPending);
      return auction;
    });

    return () => {
      contracts.forEach((c) => c.removeAllListeners());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, provider, auctionKey, refreshAuction, refreshPending, pushActivity, pushToast, pulse, mergeBids]);

  // ------------------------------------------------------------------
  // Transações
  // ------------------------------------------------------------------
  /** Envia uma transação com tratamento de erros padronizado. */
  const sendTx = useCallback(
    async (buildTx, afterConfirm) => {
      let acc = accountRef.current;
      if (!acc) acc = await connect();
      if (!acc) return false;
      if (chainId !== DEPLOY_CHAIN_ID) {
        pushToast(`Troque para a rede ${networkName(DEPLOY_CHAIN_ID)}.`, "error");
        return false;
      }
      try {
        // Sem ETH a carteira recusa qualquer transação (até as que só pagam gás)
        const balance = await provider.getBalance(acc);
        if (balance === 0n) {
          pushToast(
            `Sua conta ${shortAddress(acc)} não tem ETH na rede ${networkName(chainId)}. ` +
              "Use uma conta com saldo ou envie ETH para ela.",
            "error"
          );
          return false;
        }
        const signer = await provider.getSigner();
        pushToast("Confirme a transação na janela da MetaMask...", "info");
        const tx = await buildTx(signer);
        pushToast(
          chainId === DEPLOY_CHAIN_ID && chainId !== 31337
            ? `Transação ${shortAddress(tx.hash)} enviada. Aguardando o próximo bloco (na Sepolia leva de 15 a 30 s)...`
            : "Transação enviada, aguardando confirmação...",
          "info"
        );
        await tx.wait();
        pushToast("Transação confirmada na blockchain.", "success");
        afterConfirm?.();
        return true;
      } catch (err) {
        pushToast(parseError(err), "error");
        return false;
      }
    },
    [connect, chainId, provider, pushToast]
  );

  const handleCreate = ({ name, description, minBid, minutes }) =>
    sendTx(
      (signer) =>
        getFactory(signer).createAuction(
          name,
          description,
          parseEther(minBid),
          BigInt(Math.round(Number(minutes) * 60))
        ),
      loadAuctions
    );

  const handleBid = (address, valueEth) =>
    sendTx(
      (signer) => getAuction(address, signer).bid({ value: parseEther(valueEth) }),
      () => refreshAuction(address)
    );

  const handleWithdraw = (address) =>
    sendTx(
      (signer) => getAuction(address, signer).withdraw(),
      () => refreshPending(address)
    );

  const handleEnd = (address) =>
    sendTx(
      (signer) => getAuction(address, signer).end(),
      () => refreshAuction(address)
    );

  const handleEndExpired = async () => {
    setEndingExpired(true);
    await sendTx(async (signer) => {
      const factory = getFactory(signer);
      // Margem de gás: entre a estimativa e a inclusão no bloco, mais leilões podem
      // vencer (o bloco seguinte tem timestamp maior), e cada encerramento com lance
      // ainda transfere ETH ao vendedor. Gás não usado não é cobrado.
      const estimate = await factory.endExpiredAuctions.estimateGas();
      return factory.endExpiredAuctions({ gasLimit: estimate * 2n + 100000n });
    }, loadAuctions);
    setEndingExpired(false);
  };

  // ------------------------------------------------------------------
  // Renderização
  // ------------------------------------------------------------------
  const statusOf = (a) => (a.ended ? "ended" : now >= a.endTime ? "expired" : "active");
  const expiredCount = auctions.filter((a) => statusOf(a) === "expired").length;
  const pendingOf = (a) => pending[a.address.toLowerCase()] ?? 0n;

  // A conta deu lance: evento NewBid encontrado, é a líder ou tem lance superado a retirar
  const hasBidOn = (a) =>
    myBids.has(a.address.toLowerCase()) ||
    sameAddress(a.highestBidder, account) ||
    pendingOf(a) > 0n;

  const inTab = {
    all: () => true,
    // Todos os leilões em que a conta deu lance, em qualquer status (use os filtros para separar)
    bids: (a) => !!account && hasBidOn(a),
    mine: (a) => !!account && sameAddress(a.seller, account),
  };
  const tabCount = (key) => auctions.filter(inTab[key]).length;

  const visible = [...auctions]
    .reverse()
    .filter(inTab[tab])
    .filter((a) => filter === "all" || statusOf(a) === filter);

  const emptyMessage = () => {
    if (tab !== "all" && !account) return "Conecte a MetaMask para ver seus leilões e lances.";
    if (tab === "bids" && filter === "all")
      return "Você ainda não deu lances. Escolha um leilão em \"Todos os leilões\".";
    if (tab === "mine" && filter === "all")
      return "Você ainda não criou leilões. Use o formulário ao lado.";
    if (auctions.length === 0) return "Nenhum leilão criado ainda. Crie o primeiro ao lado!";
    return "Nenhum leilão neste filtro.";
  };

  return (
    <div className="app">
      <section className="hero">
        <Header
          account={account}
          chainId={chainId}
          hasWallet={hasWallet}
          onConnect={connect}
          onSwitch={handleSwitch}
        />

        <div className="hero-inner">
          <div className="hero-copy">
            <span className="eyebrow">Smart contracts na rede {networkName(DEPLOY_CHAIN_ID)}</span>
            <h2>Leilões transparentes, sem intermediários.</h2>
            <p>
              Cada leilão é um contrato próprio criado pela factory. Os lances ficam sob custódia do
              contrato, quem é superado recebe o valor de volta automaticamente e o vendedor é pago no
              encerramento.
            </p>
          </div>
          <dl className="stats">
            <div>
              <dt>Ativos agora</dt>
              <dd>{ready ? auctions.filter((a) => statusOf(a) === "active").length : "-"}</dd>
            </div>
            <div>
              <dt>Leilões criados</dt>
              <dd>{ready ? auctions.length : "-"}</dd>
            </div>
            <div title="Soma de todos os lances já dados (eventos NewBid na blockchain)">
              <dt>Volume em lances</dt>
              <dd>
                {ready ? formatEth(bidLog.reduce((sum, b) => sum + b.amount, 0n)) : "-"}
                <small> ETH</small>
              </dd>
            </div>
            <div>
              <dt>Lances dados</dt>
              <dd>{ready ? bidLog.length : "-"}</dd>
            </div>
          </dl>
        </div>
      </section>

      <main className="container">
        {!hasWallet && (
          <div className="notice notice-error">
            Para usar a DApp instale a extensão{" "}
            <a href="https://metamask.io/download/" target="_blank" rel="noreferrer">
              MetaMask
            </a>{" "}
            e recarregue a página.
          </div>
        )}

        {hasWallet && chainId === DEPLOY_CHAIN_ID && factoryOk === false && (
          <div className="notice notice-error">
            Nenhum contrato AuctionFactory encontrado em {shortAddress(FACTORY_ADDRESS)} na rede{" "}
            {networkName(chainId)}. Rode o script de deploy e recarregue a página.
          </div>
        )}

        <div className="layout">
          <section className="main-col">
            <nav className="tabs" role="tablist">
              {Object.entries(TABS).map(([key, label]) => (
                <button
                  key={key}
                  role="tab"
                  aria-selected={tab === key}
                  className={`tab ${tab === key ? "tab-active" : ""}`}
                  onClick={() => setTab(key)}
                >
                  {label}
                  {ready && (key === "all" || account) && (
                    <span className="tab-count">{tabCount(key)}</span>
                  )}
                </button>
              ))}
            </nav>

            <div className="toolbar">
              <div className="filters">
                {Object.entries(FILTERS).map(([key, label]) => (
                  <button
                    key={key}
                    className={`chip ${filter === key ? "chip-active" : ""}`}
                    onClick={() => setFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="toolbar-actions">
                <button
                  className="btn btn-ghost btn-icon"
                  onClick={loadAuctions}
                  disabled={!ready || loading}
                  title="Atualizar lista"
                  aria-label="Atualizar lista"
                >
                  <IconRefresh size={16} className={loading ? "spin" : undefined} />
                </button>
                <button
                  className="btn btn-outline"
                  onClick={handleEndExpired}
                  disabled={!ready || endingExpired || expiredCount === 0}
                  title="Chama endExpiredAuctions() da factory"
                >
                  <IconFlag size={16} />
                  {endingExpired ? "Encerrando..." : "Encerrar vencidos"}
                  {expiredCount > 0 && !endingExpired && <span className="badge-count">{expiredCount}</span>}
                </button>
              </div>
            </div>

            {ready && !loading && visible.length === 0 && (
              <div className="empty">
                <span className="empty-icon">
                  <IconGavel size={26} />
                </span>
                <p>{emptyMessage()}</p>
              </div>
            )}

            {/* Esqueleto de carregamento na primeira leitura */}
            {loading && auctions.length === 0 && (
              <div className="grid">
                {[0, 1].map((i) => (
                  <div key={i} className="card card-skeleton" aria-hidden="true">
                    <div className="card-cover" />
                    <div className="card-body">
                      <span className="sk sk-title" />
                      <span className="sk" />
                      <span className="sk sk-short" />
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="grid">
              {visible.map((a) => (
                <AuctionCard
                  key={a.address}
                  auction={a}
                  status={statusOf(a)}
                  now={now}
                  account={account}
                  pending={pending[a.address.toLowerCase()] ?? 0n}
                  didBid={!!account && hasBidOn(a)}
                  pulse={pulses[a.address.toLowerCase()] ?? 0}
                  onBid={handleBid}
                  onWithdraw={handleWithdraw}
                  onEnd={handleEnd}
                />
              ))}
            </div>
          </section>

          <aside className="side-col">
            <CreateAuctionForm onCreate={handleCreate} disabled={!ready} />
            <ActivityPanel items={activity} chainId={chainId} onClear={() => setActivity([])} />
          </aside>
        </div>
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <div className="footer-brand">
            <LogoMark size={28} />
            <span>Leilões Descentralizados</span>
          </div>
          <div className="footer-contract">
            <span>AuctionFactory ({networkName(DEPLOY_CHAIN_ID)})</span>
            {explorerUrl(DEPLOY_CHAIN_ID, "address", FACTORY_ADDRESS) ? (
              <a href={explorerUrl(DEPLOY_CHAIN_ID, "address", FACTORY_ADDRESS)} target="_blank" rel="noreferrer">
                <code>{FACTORY_ADDRESS}</code> <IconExternal size={12} />
              </a>
            ) : (
              <code>{FACTORY_ADDRESS}</code>
            )}
          </div>
          <span className="footer-course">INF17402 Blockchains e Smart Contracts · UFES</span>
        </div>
      </footer>

      <Toasts items={toasts} onDismiss={dismissToast} />
    </div>
  );
}
