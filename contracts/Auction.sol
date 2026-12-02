// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @notice Dados resumidos de um leilão, usados pela factory e pelo frontend.
struct AuctionInfo {
    address auctionAddress;
    address seller;
    string itemName;
    string itemDescription;
    uint256 minBid;
    uint256 endTime;
    address highestBidder;
    uint256 highestBid;
    bool ended;
    bool active;
}

/// @title Auction
/// @notice Leilão individual de um item, criado pela AuctionFactory.
contract Auction is ReentrancyGuard {
    address public immutable seller;
    address public immutable factory; // factory que criou este leilão
    string public itemName;
    string public itemDescription;
    uint256 public immutable minBid;
    uint256 public immutable endTime;

    address public highestBidder;
    uint256 public highestBid;
    bool public ended;

    /// @notice Gás repassado na devolução automática de um lance superado.
    /// @dev Suficiente para carteiras comuns e smart accounts (ex.: EIP-7702),
    ///      mas limitado para que um destinatário malicioso não consuma o gás do novo lance.
    uint256 public constant REFUND_GAS = 50_000;

    /// @notice Lances superados cuja devolução automática falhou e que podem ser retirados.
    mapping(address => uint256) public pendingReturns;

    event NewBid(address indexed bidder, uint256 amount);
    /// @notice Lance superado devolvido automaticamente ao licitante.
    event BidRefunded(address indexed bidder, uint256 amount);
    /// @notice Devolução automática falhou: o valor ficou disponível em pendingReturns.
    event RefundPending(address indexed bidder, uint256 amount);
    event Withdrawal(address indexed bidder, uint256 amount);
    event AuctionEnded(address indexed winner, uint256 amount);

    // ---------------------------------------------------------------------
    // Modifiers: validam as condições iniciais de execução das funções
    // ---------------------------------------------------------------------

    /// @dev O leilão precisa estar aberto: não encerrado e dentro do prazo.
    modifier onlyActive() {
        require(!ended, "Leilao ja encerrado");
        require(block.timestamp < endTime, "Prazo do leilao expirou");
        _;
    }

    /// @dev Somente o vendedor ou a factory que criou o leilão.
    modifier onlySellerOrFactory() {
        require(
            msg.sender == seller || msg.sender == factory,
            "Apenas vendedor ou factory"
        );
        _;
    }

    /// @dev O vendedor não pode dar lances no próprio leilão.
    modifier notSeller() {
        require(msg.sender != seller, "Vendedor nao pode dar lance");
        _;
    }

    /// @dev Só pode encerrar após o prazo, ou antes dele se ainda não houver lances.
    modifier canEnd() {
        require(!ended, "Leilao ja encerrado");
        require(
            block.timestamp >= endTime || highestBidder == address(0),
            "Leilao ainda em andamento"
        );
        _;
    }

    constructor(
        address _seller,
        string memory _itemName,
        string memory _itemDescription,
        uint256 _minBid,
        uint256 _durationSeconds
    ) {
        require(_seller != address(0), "Vendedor invalido");
        seller = _seller;
        factory = msg.sender;
        itemName = _itemName;
        itemDescription = _itemDescription;
        minBid = _minBid;
        endTime = block.timestamp + _durationSeconds;
    }

    /// @notice Dá um lance enviando ETH junto com a transação.
    /// @dev O lance superado é devolvido automaticamente ao licitante anterior.
    ///      Se a devolução falhar (ex.: contrato que recusa ETH), o valor vai para
    ///      pendingReturns e pode ser retirado com withdraw(). Assim um licitante
    ///      malicioso nunca consegue travar o leilão.
    function bid() external payable onlyActive notSeller nonReentrant {
        require(msg.value >= minBid, "Lance abaixo do minimo");
        require(msg.value > highestBid, "Lance deve superar o maior lance");

        address previousBidder = highestBidder;
        uint256 previousBid = highestBid;

        // Effects: atualiza o estado ANTES de qualquer transferência
        highestBidder = msg.sender;
        highestBid = msg.value;
        emit NewBid(msg.sender, msg.value);

        // Interactions: devolve o lance superado
        if (previousBidder != address(0)) {
            _refund(previousBidder, previousBid);
        }
    }

    /// @dev Tenta devolver `amount` a `bidder`; em caso de falha, credita em pendingReturns.
    function _refund(address bidder, uint256 amount) private {
        // Garante gás suficiente para a tentativa (regra dos 63/64). Sem isso, quem
        // enviasse o lance com pouco gás faria a devolução falhar de propósito.
        require(
            gasleft() > REFUND_GAS + REFUND_GAS / 63 + 40_000,
            "Gas insuficiente para devolver o lance anterior"
        );

        bool ok;
        // Chamada em assembly sem copiar o retorno: evita que o destinatário
        // gaste o gás do chamador devolvendo dados enormes ("returndata bomb")
        assembly {
            ok := call(REFUND_GAS, bidder, amount, 0, 0, 0, 0)
        }

        if (ok) {
            emit BidRefunded(bidder, amount);
        } else {
            pendingReturns[bidder] += amount;
            emit RefundPending(bidder, amount);
        }
    }

    /// @notice Retira lances cuja devolução automática falhou (padrão checks-effects-interactions).
    function withdraw() external nonReentrant {
        uint256 amount = pendingReturns[msg.sender];
        require(amount > 0, "Nada a retirar");

        // Zera antes de transferir para evitar reentrância
        pendingReturns[msg.sender] = 0;

        (bool ok, ) = payable(msg.sender).call{value: amount}("");
        require(ok, "Falha ao transferir");

        emit Withdrawal(msg.sender, amount);
    }

    /// @notice Encerra o leilão e transfere o maior lance ao vendedor.
    function end() external onlySellerOrFactory canEnd nonReentrant {
        ended = true;

        uint256 amount = highestBid;
        if (amount > 0) {
            (bool ok, ) = payable(seller).call{value: amount}("");
            require(ok, "Falha ao pagar vendedor");
        }

        emit AuctionEnded(highestBidder, amount);
    }

    /// @notice Indica se o leilão ainda aceita lances.
    function isActive() public view returns (bool) {
        return !ended && block.timestamp < endTime;
    }

    /// @notice Retorna todos os dados relevantes do leilão em uma única chamada.
    function getInfo() external view returns (AuctionInfo memory) {
        return
            AuctionInfo({
                auctionAddress: address(this),
                seller: seller,
                itemName: itemName,
                itemDescription: itemDescription,
                minBid: minBid,
                endTime: endTime,
                highestBidder: highestBidder,
                highestBid: highestBid,
                ended: ended,
                active: isActive()
            });
    }
}
