# Leilões Descentralizados: DApp com Contract Factory

Projeto final da disciplina **INF17402: Blockchains e Smart Contracts** (UFES, Profa. Roberta Lima Gomes).

DApp de leilões em que qualquer pessoa cria um leilão de um item, outras pessoas dão lances em ETH e, ao fim do prazo, o valor vencedor é transferido automaticamente ao vendedor. Tudo roda em smart contracts na rede de teste **Sepolia**.

- **Contrato AuctionFactory (Sepolia):** `0x59D3566d421Fa4BcecdAC41AFd7caF720E461F24`
- **Etherscan:** https://sepolia.etherscan.io/address/0x59D3566d421Fa4BcecdAC41AFd7caF720E461F24
- **DApp hospedada:** `https://PREENCHER`

## O problema

Leilões online tradicionais dependem de um intermediário (a plataforma) que guarda o dinheiro dos lances, decide quem venceu e repassa o pagamento ao vendedor. Os participantes precisam confiar que a plataforma não vai manipular lances, atrasar pagamentos ou reter valores de quem perdeu.

## A solução

Cada leilão é um **smart contract independente** que custodia os lances e aplica as regras de forma transparente:

o lance só é aceito se for maior que o lance mínimo e que o maior lance atual;

quem é superado recebe o lance de volta **automaticamente**, na mesma transação do novo lance; se a devolução falhar (ex.: um contrato que recusa ETH), o valor fica guardado e pode ser **retirado** a qualquer momento (padrão *withdraw*), sem travar o leilão;

ao fim do prazo, o leilão é encerrado e o maior lance vai direto para o vendedor;

todo o histórico (criações, lances, retiradas, encerramentos) fica registrado em **eventos** na blockchain e aparece em tempo real na interface.

Um contrato principal, a **AuctionFactory**, cria esses leilões, mantém o registro de todos eles e interage com eles (leitura consolidada dos dados e encerramento em lote dos vencidos).

## Arquitetura

```
                        ┌───────────────────────────────┐
   Usuário (MetaMask) ─▶│        AuctionFactory         │  contrato principal
                        │  owner, auctions[], isAuction │
                        │                               │
                        │ createAuction()  ── new ──────┼──┐
                        │ getAuctionInfo() ── getInfo() │  │
                        │ getAllAuctionsInfo() getInfo()│  │  chamadas
                        │ endExpiredAuctions() ─ end()  │  │  factory -> filho
                        │ endAuction()     ── end()     │  │
                        └───────────────────────────────┘  │
                                                           ▼
             ┌──────────────┐   ┌──────────────┐   ┌──────────────┐
             │   Auction #1 │   │   Auction #2 │   │   Auction #N │  contratos filhos
             │ bid()        │   │ bid()        │   │ bid()        │
             │ withdraw()   │   │ withdraw()   │   │ withdraw()   │
             │ end()        │   │ end()        │   │ end()        │
             │ getInfo()    │   │ getInfo()    │   │ getInfo()    │
             └──────────────┘   └──────────────┘   └──────────────┘
                    ▲ eventos: NewBid, BidRefunded, RefundPending,
                    │          Withdrawal, AuctionEnded
                    │
   Frontend React (ethers v6) escuta AuctionCreated (factory) e os
   eventos de cada Auction, atualiza os cards, o painel de atividade
   e mostra toasts.
```

### Estrutura de pastas

```
contracts/
  Auction.sol              leilão individual
  AuctionFactory.sol       contrato principal (factory)
  test/TestBidder.sol      licitante de teste que recusa ETH ou consome o gás (só para os testes)
test/
  AuctionFactory.test.js   testes unitários (Mocha/Chai)
scripts/
  deploy.js                deploy + exporta endereço e ABIs para o frontend
  seed.js                  cria leilões e lances de exemplo (rede local)
frontend/                  DApp React (Vite + ethers v6)
  src/contracts/           endereço da factory e ABIs (gerados pelo deploy)
  src/lib/ethereum.js      provider, contratos, tratamento de erros
  src/App.jsx              estado, leitura, transações e captura de eventos
  src/components/          Header, CreateAuctionForm, AuctionCard, ActivityPanel, Toasts
hardhat.config.js          redes hardhat, localhost e sepolia
```

## Como cada requisito da disciplina é atendido

| Requisito                                                             | Onde                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Contract Factory**: o contrato principal cria novos contratos | [`contracts/AuctionFactory.sol`](contracts/AuctionFactory.sol), função `createAuction()`: `new Auction(msg.sender, ...)`, guarda o endereço em `auctions[]` e `isAuction`                                                                                                                                                                                                                                                                                                                           |
| **Interação com os contratos criados**                        | `AuctionFactory.createAuction()` lê `auction.endTime()`; `getAuctionInfo()` chama `Auction(auction).getInfo()`; `getAllAuctionsInfo()` chama `getInfo()` de cada filho; `endExpiredAuctions()` lê `ended()`/`endTime()` e chama `end()` nos vencidos; `endAuction()` chama `Auction(auction).end()`                                                                                                                                                                                   |
| **Modifiers**                                                   | `Auction.sol`: `onlyActive`, `onlySellerOrFactory`, `notSeller`, `canEnd` (além de `nonReentrant` da OpenZeppelin). `AuctionFactory.sol`: `onlyOwner`, `onlyKnownAuction`                                                                                                                                                                                                                                                                                                                    |
| **Eventos emitidos**                                            | `AuctionFactory`: `AuctionCreated`, `ExpiredAuctionsEnded`. `Auction`: `NewBid`, `BidRefunded`, `RefundPending`, `Withdrawal`, `AuctionEnded` (com parâmetros `indexed`)                                                                                                                                                                                                                                                                                                                                                       |
| **Frontend captura e reage aos eventos**                        | [`frontend/src/App.jsx`](frontend/src/App.jsx): `useEffect` "Captura de eventos da FACTORY" (`factory.on("AuctionCreated")`, `factory.on("ExpiredAuctionsEnded")`) e "Captura de eventos de CADA AUCTION" (`auction.on("NewBid" / "BidRefunded" / "RefundPending" / "AuctionEnded" / "Withdrawal")`). A aba **Meus lances** também consulta eventos `NewBid` passados filtrando pelo `bidder` (`indexed`). Cada evento atualiza o card (sem recarregar a página, com destaque visual), adiciona uma linha no painel **Atividade recente** e mostra um toast. Os listeners são removidos no cleanup (`off` / `removeAllListeners`) |
| **Unit tests**                                                  | [`test/AuctionFactory.test.js`](test/AuctionFactory.test.js): 26 testes com Mocha/Chai, `loadFixture`, `time.increase`, `changeEtherBalance(s)`                                                                                                                                                                                                                                                                                                                                                             |
| **Deploy na Sepolia**                                           | [`hardhat.config.js`](hardhat.config.js) (rede `sepolia` com `vars`) e [`scripts/deploy.js`](scripts/deploy.js)                                                                                                                                                                                                                                                                                                                                                                                           |
| **Acesso HTTP à DApp**                                         | build estático do Vite (`frontend/dist`), hospedável no GitHub Pages ou com `npx serve`                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Código no GitHub**                                           | este repositório                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

### Regras dos contratos

**Auction**

- `bid()` (payable): leilão ativo, `msg.value >= minBid`, `msg.value > highestBid`, vendedor não pode dar lance. O estado é atualizado **antes** de qualquer transferência e, em seguida, o lance anterior é **devolvido automaticamente** ao licitante superado (evento `BidRefunded`).
- Devolução com plano B: a transferência recebe no máximo `REFUND_GAS` (50.000) de gás e é feita sem copiar o retorno. Se falhar, o valor vai para `pendingReturns` (evento `RefundPending`) e o novo lance é aceito normalmente. Assim, um licitante que recusa ETH ou consome todo o gás **não consegue travar o leilão**. O `bid()` também exige gás suficiente para a tentativa, para que ninguém force a falha enviando pouco gás.
- `withdraw()`: devolve `pendingReturns[msg.sender]` (só usado quando a devolução automática falhou), zerando o saldo **antes** da transferência (checks-effects-interactions).
- `end()`: só vendedor ou factory; só após `endTime`, ou antes disso se não houver lances (o vendedor pode cancelar um leilão sem lances). Transfere `highestBid` ao vendedor.
- `getInfo()` e `isActive()`: leitura para a factory e o frontend.

**AuctionFactory**

- `createAuction(nome, descrição, minBid, duração)`: nome não vazio, `minBid > 0`, duração entre 1 minuto e 30 dias.
- `endExpiredAuctions()`: qualquer pessoa pode chamar; encerra apenas leilões vencidos e ainda abertos. Usa `try/catch` para que a falha de um leilão não impeça os demais.
- `endAuction(address)`: apenas o owner, apenas leilões conhecidos (as regras do `end()` continuam valendo).

## Pré-requisitos

- Node.js 18+ (testado com Node 22/24; o Hardhat 2 pode avisar que a versão não é oficialmente suportada, o aviso pode ser ignorado)
- Extensão MetaMask no navegador

> **Windows (PowerShell):** os comandos abaixo foram escritos para funcionar no PowerShell (um comando por linha, sem `&&`). Se aparecer o erro "running scripts is disabled on this system" ao rodar `npm`/`npx`, execute uma vez `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` e reabra o terminal.

## Rodando localmente

```bash
# 1. Dependências
npm install
cd frontend
npm install
cd ..

# 2. Compilar e testar
npx hardhat compile
npx hardhat test

# 3. Em um terminal: nó local (deixe aberto)
npx hardhat node

# 4. Em outro terminal: deploy + dados de exemplo
npx hardhat run scripts/deploy.js --network localhost
npx hardhat run scripts/seed.js --network localhost

# 5. Frontend
cd frontend
npm run dev        # http://localhost:5173
```

Na MetaMask:

1. Adicione a rede **Hardhat Local**: RPC `http://127.0.0.1:8545`, chainId `31337`, moeda `ETH` (o botão "Trocar para Hardhat Local" da DApp faz isso automaticamente).
2. Importe uma das contas impressas pelo `npx hardhat node` (chaves privadas públicas de teste, **nunca** use-as na rede principal). Contas úteis após o seed:
   - conta #1 `0x7099...79C8`: vendedora dos leilões 1 e 2 (pode encerrar após o prazo);
   - conta #3 `0x90F7...b906` e conta #5 `0x9965...A4dc`: tiveram lances superados, que foram devolvidos automaticamente (veja os eventos `BidRefunded`).
3. Para usar sua própria conta da MetaMask na rede local, envie ETH de teste para ela (a conta precisa de saldo até para pagar o gás):
   ```bash
   npx hardhat fund --to 0xSEU_ENDERECO --network localhost          # 100 ETH
   npx hardhat fund --to 0xSEU_ENDERECO --amount 500 --network localhost
   ```
4. Sempre que reiniciar o `npx hardhat node`, refaça o deploy, o seed e o `fund` e, na MetaMask, use *Configurações > Avançado > Limpar dados da aba de atividade* para zerar o nonce da conta.

> Se `npx hardhat node` falhar com `EADDRINUSE ... 8545`, já existe outro nó aberto: feche o outro terminal (ou `Ctrl+C` nele).

O leilão "Bicicleta" do seed dura 3 minutos: depois disso o card aparece como "Vencido, sem encerrar" e o botão "Encerrar leilões vencidos" fica habilitado.

## Deploy na Sepolia

### O que é necessário

- Uma chave de API da **Infura** (crie um projeto em https://developer.metamask.io/ e copie a *API Key*).
- Uma conta de **teste** na MetaMask com SepoliaETH. SepoliaETH pode ser obtido em faucets como https://cloud.google.com/application/web3/faucet/ethereum/sepolia.

### Passo a passo

As chaves **não ficam no código**: usamos as variáveis de configuração do Hardhat, gravadas fora do repositório. Cada comando `vars set` pede o valor no terminal.

```bash
# 1. Configurar as chaves (só na primeira vez)
npx hardhat vars set INFURA_API_KEY
npx hardhat vars set SEPOLIA_PRIVATE_KEY

# 2. Conferir que os testes passam
npx hardhat test

# 3. Deploy na Sepolia
npx hardhat run scripts/deploy.js --network sepolia
```

Atenção à `SEPOLIA_PRIVATE_KEY`: é a **chave privada** (64 caracteres hexadecimais, com ou sem `0x`), obtida na MetaMask em *Detalhes da conta > Mostrar chave privada*. Não é o endereço da conta (`0x` + 40 caracteres). Se a chave for inválida, o Hardhat mostra um aviso e a rede `sepolia` fica sem conta.

O script imprime a rede, a conta, o saldo e o endereço da factory:

```
Rede: sepolia (chainId 11155111)
Conta de deploy: 0x8F6e...b6db
AuctionFactory implantada em: 0x59D3...1F24
Endereço e ABIs salvos em .../frontend/src/contracts
```

e atualiza `frontend/src/contracts/contract-address.json` (com `chainId: 11155111`) e as ABIs. A partir daí o frontend passa a usar o contrato da Sepolia.

```bash
# 4. Conferir no Etherscan
#    https://sepolia.etherscan.io/address/<ENDERECO_DA_FACTORY>

# 5. Testar a DApp com a MetaMask na rede Sepolia
cd frontend
npm run dev
cd ..

# 6. Preencher o endereço no topo deste README e enviar para o GitHub
git add README.md frontend/src/contracts/contract-address.json frontend/src/contracts/AuctionFactory.json frontend/src/contracts/Auction.json
git commit -m "Deploy da AuctionFactory na Sepolia"
git push

# 7. Gerar e publicar o build (veja a seção seguinte)
```

Observações:

- Na Sepolia cada transação leva em média de 15 a 30 segundos para ser confirmada (um bloco a cada ~12 s). A DApp mostra "Confirme a transação na janela da MetaMask..." enquanto espera a assinatura e "Aguardando o próximo bloco..." depois de enviada.
- Rodar `deploy.js --network localhost` **sobrescreve** o `contract-address.json` com o endereço local. Antes de fazer commit ou gerar o build para entrega, confira que o arquivo está com `"chainId": 11155111` (ou rode o deploy na Sepolia de novo).
- Cada deploy cria uma factory **nova e vazia**: os leilões criados na factory anterior continuam existindo na blockchain, mas a DApp passa a mostrar apenas os da nova.

## Build e hospedagem do frontend

**Atalhos (rodar na raiz do projeto):**

```bash
npm run frontend:dev       # servidor de desenvolvimento
npm run frontend:build     # gera frontend/dist
npm run frontend:publish   # gera o build e publica no GitHub Pages
```

O `npm run dev` serve apenas para desenvolvimento (só no seu computador, enquanto o terminal estiver aberto). Para a entrega, gere o **build**: arquivos estáticos (HTML, JS e CSS) em `frontend/dist`, que podem ser servidos por qualquer servidor web. O build é uma "foto" do código e do `contract-address.json` no momento em que foi gerado: depois de qualquer mudança ou novo deploy, gere e publique de novo.

```bash
cd frontend
npm run build      # gera frontend/dist (base './', funciona em subpastas)
```

**Opção A: máquina do laboratório**

```bash
npx serve frontend/dist -l 3000     # http://<ip-da-maquina>:3000
```

Mantenha o terminal aberto enquanto a DApp precisar estar acessível.

**Opção B: GitHub Pages**

```bash
cd frontend
npm run build
npx gh-pages -d dist                # publica em https://<usuario>.github.io/<repositorio>/
```

(ou envie o conteúdo de `frontend/dist` para a branch `gh-pages` manualmente / via GitHub Actions). Ative o Pages em *Settings > Pages* apontando para a branch `gh-pages`.

## Testes

```bash
npx hardhat test
```

Cobertura dos testes (`test/AuctionFactory.test.js`):

- criação de leilão pela factory e evento `AuctionCreated`;
- `require` do `createAuction` (nome vazio, `minBid` zero, duração inválida);
- lance válido, evento `NewBid` e atualização de `highestBid`;
- lances abaixo do mínimo / do maior lance, lance do vendedor e lance após o prazo revertendo;
- lance superado devolvido automaticamente com evento `BidRefunded` (`changeEtherBalances`);
- licitante (contrato) que recusa ETH ou consome todo o gás: valor vai para `pendingReturns` com `RefundPending`, o leilão não trava e `withdraw` devolve depois;
- lance com gás insuficiente para a devolução revertendo (não é possível forçar o plano B);
- `end()` antes do prazo revertendo, permissão de `end()`, encerramento sem lances e, após `time.increase`, transferência ao vendedor com evento `AuctionEnded`;
- `getAuctionInfo` / `getAllAuctionsInfo` retornando os dados dos filhos;
- `endExpiredAuctions` encerrando apenas os vencidos;
- `endAuction` restrito ao owner e a leilões conhecidos.

## Tecnologias

Solidity 0.8.24, Hardhat 2, OpenZeppelin Contracts 5 (`ReentrancyGuard`), ethers v6, Mocha/Chai, React 18, Vite 6, MetaMask.
