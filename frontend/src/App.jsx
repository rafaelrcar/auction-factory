// =====================================================================
// App.jsx: o "cérebro" da DApp
//
// Este componente concentra toda a lógica que conversa com a blockchain:
//   1. Carteira e rede ......... conecta a MetaMask e confere se a rede é a do deploy
//   2. Leitura ................. lista os leilões chamando a factory (grátis)
//   3. Histórico ............... lê eventos NewBid passados (volume, "Meus lances")
//   4. Eventos ao vivo ......... escuta a factory e cada leilão e reage na tela
//   5. Transações .............. criar, dar lance, retirar, encerrar (via sendTx)
//   6. Renderização ............ abas, filtros, cards, formulário e atividade
//
// Os componentes em ./components só desenham a tela; quem decide o que
// mostrar e o que enviar ao contrato é este arquivo.
// =====================================================================

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
// Do ethers: Interface (lê a ABI), dataSlice/getAddress (decodificam endereços
// dos logs) e parseEther (converte "0.05" ETH para wei, um inteiro BigInt)
import { Interface, dataSlice, getAddress, parseEther } from "ethers";
import Header from "./components/Header.jsx";
import CreateAuctionForm from "./components/CreateAuctionForm.jsx";
import AuctionCard from "./components/AuctionCard.jsx";
import ActivityPanel from "./components/ActivityPanel.jsx";
import Toasts from "./components/Toasts.jsx";
import { IconExternal, IconFlag, IconGavel, IconRefresh } from "./components/Icons.jsx";
import { LogoMark } from "./components/Logo.jsx";
// Funções de apoio da camada blockchain (ver lib/ethereum.js)
import {
  AUCTION_ABI, // ABI do contrato Auction (gerada pelo deploy)
  DEPLOY_BLOCK, // bloco em que a factory foi implantada
  DEPLOY_CHAIN_ID, // rede do deploy (Sepolia = 11155111, local = 31337)
  FACTORY_ADDRESS, // endereço da AuctionFactory (contract-address.json)
  createProvider, // conexão de leitura via MetaMask
  explorerUrl, // links para o Etherscan
  formatEth, // wei -> texto em ETH ("0.05")
  getAuction, // "controle remoto" de um leilão: new Contract(endereço, ABI, runner)
  getFactory, // "controle remoto" da factory
  networkName,
  parseError, // extrai a mensagem do require dos erros do ethers/MetaMask
  parseInfo, // struct AuctionInfo -> objeto JS simples
  sameAddress, // compara endereços ignorando maiúsculas/minúsculas
  shortAddress, // 0x8F6e...b6db
  switchNetwork, // pede à MetaMask para trocar de rede
} from "./lib/ethereum.js";

// Filtros por status do leilão (calculado em statusOf, mais abaixo)
const FILTERS = {
  all: "Todos",
  active: "Ativos",
  expired: "Vencidos",
  ended: "Encerrados",
};

// Abas do topo da lista
const TABS = {
  all: "Todos os leilões",
  bids: "Meus lances",
  mine: "Meus leilões",
};

// "Tópico" do evento NewBid: o hash da assinatura "NewBid(address,uint256)".
// Na blockchain, todo log guarda esse hash em topics[0]; é ele que usamos
// para pedir ao nó "me dê só os eventos NewBid".
const NEW_BID_TOPIC = new Interface(AUCTION_ABI).getEvent("NewBid").topicHash;

export default function App() {
  // A MetaMask injeta window.ethereum na página. Sem ele, não há carteira.
  const hasWallet = typeof window !== "undefined" && !!window.ethereum;
  // Provider criado UMA vez (useState com função só roda na primeira renderização)
  const [provider] = useState(() => (hasWallet ? createProvider() : null));

  // ---------------- Estado da tela ----------------
  const [account, setAccount] = useState(null); // conta conectada na MetaMask
  const [chainId, setChainId] = useState(null); // rede atual da MetaMask
  const [factoryOk, setFactoryOk] = useState(null); // existe factory no endereço? (null = verificando)
  const [auctions, setAuctions] = useState([]); // dados de todos os leilões (lidos da factory)
  const [pending, setPending] = useState({}); // endereço do leilão -> valor a retirar (bigint)
  const [activity, setActivity] = useState([]); // linhas do painel "Atividade recente"
  const [toasts, setToasts] = useState([]); // notificações no canto da tela
  const [pulses, setPulses] = useState({}); // contador por leilão: faz o card "piscar" ao atualizar
  const [loading, setLoading] = useState(false);
  const [endingExpired, setEndingExpired] = useState(false); // botão "Encerrar vencidos" ocupado
  const [filter, setFilter] = useState("all");
  const [tab, setTab] = useState("all");
  const [bidLog, setBidLog] = useState([]); // todos os lances (eventos NewBid) da factory atual

  /** Junta lances novos ao histórico, sem duplicar o mesmo evento. */
  const mergeBids = useCallback((items) => {
    setBidLog((prev) => {
      // A chave de cada lance é "hashDaTransação-posiçãoDoLog": única por evento
      const keys = new Set(prev.map((b) => b.key));
      const fresh = items.filter((b) => !keys.has(b.key));
      return fresh.length ? [...prev, ...fresh] : prev;
    });
  }, []);
  // Horário atual em segundos (mesma unidade do endTime do contrato)
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));

  // Refs: os handlers de eventos são criados uma vez e "congelariam" o estado
  // daquele momento. Com refs, eles sempre leem a conta e a lista mais recentes.
  const accountRef = useRef(account);
  const auctionsRef = useRef(auctions);
  const seenEvents = useRef(new Set()); // eventos já processados (evita duplicatas)
  accountRef.current = account;
  auctionsRef.current = auctions;

  // A DApp só libera ações quando: há carteira, a rede é a do deploy
  // e existe de fato um contrato no endereço da factory.
  const ready = !!provider && chainId === DEPLOY_CHAIN_ID && factoryOk === true;

  // Relógio da contagem regressiva: atualiza "now" a cada segundo
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id); // cleanup: para o relógio ao desmontar
  }, []);

  // ------------------------------------------------------------------
  // Toasts e painel de atividade (as "reações" visuais aos eventos)
  // ------------------------------------------------------------------

  // Mostra uma notificação e a remove sozinha depois de 6 segundos
  const pushToast = useCallback((text, kind = "info") => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
  }, []);

  // Fecha uma notificação ao clicar nela
  const dismissToast = useCallback((id) => {
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  // Adiciona uma linha no topo do painel "Atividade recente" (máximo de 50)
  const pushActivity = useCallback((entry) => {
    setActivity((a) =>
      [{ id: `${Date.now()}-${Math.random()}`, time: new Date(), ...entry }, ...a].slice(0, 50)
    );
  }, []);

  // Faz o card de um leilão piscar (o AuctionCard observa esse contador)
  const pulse = useCallback((address) => {
    const key = address.toLowerCase();
    setPulses((p) => ({ ...p, [key]: (p[key] ?? 0) + 1 }));
  }, []);

  // ------------------------------------------------------------------
  // 1. Carteira e rede
  // ------------------------------------------------------------------
  useEffect(() => {
    if (!hasWallet) return;
    const eth = window.ethereum;

    // Restaura a conexão sem abrir popup: eth_accounts só devolve contas
    // que o usuário já autorizou antes neste site
    eth.request({ method: "eth_accounts" }).then((accs) => setAccount(accs[0] ?? null));
    eth.request({ method: "eth_chainId" }).then((id) => setChainId(Number(id)));

    // Reage a mudanças feitas na própria MetaMask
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

  // Botão "Conectar MetaMask": eth_requestAccounts abre o pedido de permissão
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

  // Botão "Trocar para Sepolia" do aviso de rede errada
  const handleSwitch = useCallback(async () => {
    try {
      await switchNetwork(DEPLOY_CHAIN_ID);
    } catch (err) {
      pushToast(parseError(err), "error");
    }
  }, [pushToast]);

  // Verifica se a factory existe na rede atual.
  // getCode devolve o bytecode guardado no endereço; "0x" significa "nenhum contrato aqui".
  useEffect(() => {
    if (!provider || chainId === null) return;
    if (chainId !== DEPLOY_CHAIN_ID) {
      setFactoryOk(false);
      return;
    }
    let cancelled = false; // evita atualizar o estado se a rede mudar no meio da consulta
    provider
      .getCode(FACTORY_ADDRESS)
      .then((code) => !cancelled && setFactoryOk(code !== "0x"))
      .catch(() => !cancelled && setFactoryOk(false));
    return () => {
      cancelled = true;
    };
  }, [provider, chainId]);

  // ------------------------------------------------------------------
  // 2. Leitura de dados (grátis: funções view, sem assinatura)
  //    Requisito "factory interage com os filhos": a factory chama getInfo()
  //    em cada leilão e devolve tudo de uma vez.
  // ------------------------------------------------------------------
  const loadAuctions = useCallback(async () => {
    if (!ready) return;
    setLoading(true);
    try {
      // Contract com o PROVIDER como runner = só leitura
      const infos = await getFactory(provider).getAllAuctionsInfo();
      setAuctions(infos.map(parseInfo));
    } catch (err) {
      pushToast(`Erro ao carregar leilões: ${parseError(err)}`, "error");
    } finally {
      setLoading(false);
    }
  }, [ready, provider, pushToast]);

  // Lê pendingReturns(conta) de um leilão: decide se o card mostra "Retirar lance"
  const refreshPending = useCallback(
    async (address) => {
      const acc = accountRef.current;
      if (!provider || !acc) return;
      try {
        // Leitura de um mapping público: o Solidity gerou a função pendingReturns(address)
        const value = await getAuction(address, provider).pendingReturns(acc);
        setPending((p) => ({ ...p, [address.toLowerCase()]: value }));
      } catch {
        /* ignora: o card simplesmente não mostra o botão */
      }
    },
    [provider]
  );

  // Atualiza um único card, consultando o leilão através da factory (getAuctionInfo).
  // Usado quando chega um evento: não precisa recarregar a lista inteira.
  const refreshAuction = useCallback(
    async (address) => {
      if (!provider) return;
      try {
        const info = parseInfo(await getFactory(provider).getAuctionInfo(address));
        setAuctions((list) => {
          const exists = list.some((a) => sameAddress(a.address, address));
          return exists
            ? list.map((a) => (sameAddress(a.address, address) ? info : a)) // substitui o card
            : [...list, info]; // leilão novo: adiciona no fim
        });
        refreshPending(address);
      } catch (err) {
        console.error(err);
      }
    },
    [provider, refreshPending]
  );

  // Carrega a lista assim que a DApp fica "ready"
  useEffect(() => {
    loadAuctions();
  }, [loadAuctions]);

  // auctionKey: texto com os endereços de todos os leilões ("0xA,0xB,...").
  // Muda só quando entra ou sai um leilão, então serve de gatilho para
  // reinscrever os listeners e reler o histórico.
  const auctionKey = useMemo(() => auctions.map((a) => a.address).join(","), [auctions]);

  // Recarrega os saldos pendentes ao trocar de conta ou de lista
  useEffect(() => {
    setPending({});
    if (!account) return;
    auctionKey
      .split(",")
      .filter(Boolean)
      .forEach((addr) => refreshPending(addr));
  }, [account, auctionKey, refreshPending]);

  // ------------------------------------------------------------------
  // 3. Histórico de lances (eventos passados)
  //    O contrato guarda só o MAIOR lance de cada leilão, então lemos na
  //    blockchain todos os eventos NewBid emitidos desde o deploy da factory.
  //    Serve para o volume total, o número de lances e a aba "Meus lances".
  // ------------------------------------------------------------------
  useEffect(() => {
    if (!ready || !auctionKey) return;
    let cancelled = false;
    provider
      .getLogs({
        address: auctionKey.split(","), // de quais contratos (todos os leilões)
        topics: [NEW_BID_TOPIC], // qual evento (só NewBid)
        fromBlock: DEPLOY_BLOCK, // desde o deploy (não precisa varrer a rede toda)
        toBlock: "latest",
      })
      .then((logs) => {
        if (cancelled) return;
        // Cada log tem: address (quem emitiu), topics (assinatura + campos indexed)
        // e data (campos não indexados, codificados em hexadecimal)
        mergeBids(
          logs.map((log) => ({
            key: `${log.transactionHash}-${log.index}`,
            auction: log.address.toLowerCase(),
            // topics[1] = bidder, em 32 bytes; os 20 bytes finais são o endereço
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

  // Leilões em que a conta conectada deu lance (derivado do histórico)
  const myBids = useMemo(
    () => new Set(bidLog.filter((b) => sameAddress(b.bidder, account)).map((b) => b.auction)),
    [bidLog, account]
  );

  // Nome do item de um leilão, para as mensagens ("Novo lance no leilão Bicicleta")
  const nameOf = (address) =>
    auctionsRef.current.find((a) => sameAddress(a.address, address))?.itemName ??
    shortAddress(address);

  /** Evita processar o mesmo log duas vezes (ex.: reinscrição de listeners). */
  const isNewEvent = (payload) => {
    const log = payload?.log;
    if (!log) return true;
    const key = `${log.transactionHash}-${log.index}`; // identidade única do evento
    if (seenEvents.current.has(key)) return false;
    seenEvents.current.add(key);
    return true;
  };

  // ------------------------------------------------------------------
  // 4a. Eventos ao vivo da FACTORY: AuctionCreated e ExpiredAuctionsEnded
  //     Requisito "a interface captura os eventos e reage a eles".
  //     contract.on(evento, função): os parâmetros chegam na mesma ordem da
  //     declaração em Solidity; o último (payload) traz o log bruto.
  // ------------------------------------------------------------------
  useEffect(() => {
    if (!ready) return;
    const factory = getFactory(provider);

    // Nasceu um leilão: adiciona o card, destaca, registra e notifica
    const onCreated = (auction, seller, itemName, endTime, payload) => {
      if (!isNewEvent(payload)) return;
      refreshAuction(auction); // lê o leilão novo pela factory
      pulse(auction);
      const text = `Novo leilão criado: "${itemName}" por ${shortAddress(seller)}`;
      pushActivity({ type: "created", text, txHash: payload?.log?.transactionHash });
      pushToast(text, "success");
    };

    // Encerramento em lote feito pela factory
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
  // 4b. Eventos ao vivo de CADA LEILÃO: NewBid, BidRefunded, RefundPending,
  //     Withdrawal e AuctionEnded.
  //     Roda de novo sempre que a lista de leilões muda (auctionKey), para
  //     passar a escutar também os leilões recém-criados.
  // ------------------------------------------------------------------
  useEffect(() => {
    if (!ready || !auctionKey) return;
    const contracts = auctionKey.split(",").map((address) => {
      const auction = getAuction(address, provider);

      // Novo lance: atualiza o card, o histórico, a atividade e notifica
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

      // Leilão encerrado: o card passa para "Encerrado" e mostra o vencedor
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
        // Só notifica quem recebeu a devolução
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
        refreshPending(address); // faz o botão "Retirar lance" aparecer
        pushActivity({
          type: "withdraw",
          text: `Devolução automática de ${formatEth(amount)} ETH para ${shortAddress(bidder)} falhou: valor disponível para retirada`,
          txHash: payload?.log?.transactionHash,
        });
        if (sameAddress(bidder, accountRef.current)) {
          pushToast(`Seu lance de ${formatEth(amount)} ETH não pôde ser devolvido automaticamente. Use "Retirar lance".`, "info");
        }
      };

      // Alguém retirou o valor pendente (plano B)
      const onWithdrawal = (bidder, amount, payload) => {
        if (!isNewEvent(payload)) return;
        refreshPending(address); // o botão "Retirar lance" some
        const text = `${shortAddress(bidder)} retirou ${formatEth(amount)} ETH do leilão "${nameOf(address)}"`;
        pushActivity({ type: "withdraw", text, txHash: payload?.log?.transactionHash });
        if (sameAddress(bidder, accountRef.current)) pushToast(text, "success");
      };

      // Inscreve os 5 ouvintes neste leilão
      auction.on("NewBid", onNewBid);
      auction.on("AuctionEnded", onEnded);
      auction.on("Withdrawal", onWithdrawal);
      auction.on("BidRefunded", onRefunded);
      auction.on("RefundPending", onRefundPending);
      return auction;
    });

    // Cleanup: ao mudar a lista ou desmontar, remove todos os ouvintes antigos
    // (senão eles continuariam rodando e duplicando as reações)
    return () => {
      contracts.forEach((c) => c.removeAllListeners());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, provider, auctionKey, refreshAuction, refreshPending, pushActivity, pushToast, pulse, mergeBids]);

  // ------------------------------------------------------------------
  // 5. Transações (escrita: custam gás e precisam de assinatura)
  // ------------------------------------------------------------------
  /**
   * Envia uma transação com tratamento de erros padronizado.
   * buildTx(signer) monta a chamada ao contrato; afterConfirm roda depois do bloco.
   * Devolve true se a transação foi confirmada.
   */
  const sendTx = useCallback(
    async (buildTx, afterConfirm) => {
      // Precisa de conta conectada (se não houver, pede para conectar)
      let acc = accountRef.current;
      if (!acc) acc = await connect();
      if (!acc) return false;
      // Precisa estar na rede do deploy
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
        // Signer = a conta conectada, capaz de assinar (a chave fica na MetaMask)
        const signer = await provider.getSigner();
        pushToast("Confirme a transação na janela da MetaMask...", "info");
        // 1ª espera: termina quando o usuário assina e a transação é ENVIADA
        const tx = await buildTx(signer);
        pushToast(
          chainId === DEPLOY_CHAIN_ID && chainId !== 31337
            ? `Transação ${shortAddress(tx.hash)} enviada. Aguardando o próximo bloco (na Sepolia leva de 15 a 30 s)...`
            : "Transação enviada, aguardando confirmação...",
          "info"
        );
        // 2ª espera: termina quando a transação ENTRA EM UM BLOCO
        await tx.wait();
        pushToast("Transação confirmada na blockchain.", "success");
        afterConfirm?.();
        return true;
      } catch (err) {
        // require que falhou, recusa na MetaMask, falta de saldo...
        pushToast(parseError(err), "error");
        return false;
      }
    },
    [connect, chainId, provider, pushToast]
  );

  // "Criar leilão": factory.createAuction (requisito Contract Factory).
  // O lance mínimo vai em wei e a duração em segundos, como o contrato espera.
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

  // "Dar lance": auction.bid() com { value } = o ETH enviado (vira msg.value no contrato)
  const handleBid = (address, valueEth) =>
    sendTx(
      (signer) => getAuction(address, signer).bid({ value: parseEther(valueEth) }),
      () => refreshAuction(address)
    );

  // "Retirar lance": auction.withdraw() (plano B, quando a devolução automática falhou)
  const handleWithdraw = (address) =>
    sendTx(
      (signer) => getAuction(address, signer).withdraw(),
      () => refreshPending(address)
    );

  // "Encerrar" (vendedor): auction.end() paga o maior lance ao vendedor
  const handleEnd = (address) =>
    sendTx(
      (signer) => getAuction(address, signer).end(),
      () => refreshAuction(address)
    );

  // "Encerrar vencidos": factory.endExpiredAuctions() chama end() em cada filho vencido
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
  // 6. Renderização: dados derivados e JSX
  // ------------------------------------------------------------------

  // Status calculado no site: encerrado (ended), vencido (prazo passou mas
  // ninguém chamou end) ou ativo. Usa o relógio do computador.
  const statusOf = (a) => (a.ended ? "ended" : now >= a.endTime ? "expired" : "active");
  const expiredCount = auctions.filter((a) => statusOf(a) === "expired").length;
  const pendingOf = (a) => pending[a.address.toLowerCase()] ?? 0n;

  // A conta deu lance: evento NewBid encontrado, é a líder ou tem lance superado a retirar
  const hasBidOn = (a) =>
    myBids.has(a.address.toLowerCase()) ||
    sameAddress(a.highestBidder, account) ||
    pendingOf(a) > 0n;

  // Regra de cada aba
  const inTab = {
    all: () => true,
    // Todos os leilões em que a conta deu lance, em qualquer status (use os filtros para separar)
    bids: (a) => !!account && hasBidOn(a),
    mine: (a) => !!account && sameAddress(a.seller, account),
  };
  const tabCount = (key) => auctions.filter(inTab[key]).length;

  // Lista final exibida: mais novos primeiro, filtrada pela aba e pelo status
  const visible = [...auctions]
    .reverse()
    .filter(inTab[tab])
    .filter((a) => filter === "all" || statusOf(a) === filter);

  // Mensagem quando a lista está vazia, de acordo com a aba e o filtro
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
      {/* Faixa azul do topo: logo, carteira, texto de apresentação e estatísticas */}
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
          {/* Estatísticas: as duas primeiras vêm da factory; volume e lances vêm do histórico de eventos */}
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
        {/* Avisos: sem MetaMask, ou factory inexistente na rede atual */}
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
          {/* Coluna principal: abas, filtros e cards */}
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
                {/* Recarrega a lista lendo a factory de novo */}
                <button
                  className="btn btn-ghost btn-icon"
                  onClick={loadAuctions}
                  disabled={!ready || loading}
                  title="Atualizar lista"
                  aria-label="Atualizar lista"
                >
                  <IconRefresh size={16} className={loading ? "spin" : undefined} />
                </button>
                {/* Encerramento em lote pela factory (qualquer pessoa pode chamar) */}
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

            {/* Um card por leilão. As ações do card chamam as funções handle* acima */}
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

          {/* Coluna lateral: formulário de criação e painel de eventos */}
          <aside className="side-col">
            <CreateAuctionForm onCreate={handleCreate} disabled={!ready} />
            <ActivityPanel items={activity} chainId={chainId} onClear={() => setActivity([])} />
          </aside>
        </div>
      </main>

      {/* Rodapé com o endereço da factory e link para o Etherscan */}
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

      {/* Notificações flutuantes */}
      <Toasts items={toasts} onDismiss={dismissToast} />
    </div>
  );
}
