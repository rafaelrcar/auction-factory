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

    /// @notice Lances superados que ainda podem ser retirados por seus donos.
    mapping(address => uint256) public pendingReturns;

    event NewBid(address indexed bidder, uint256 amount);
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
    function bid() external payable onlyActive notSeller nonReentrant {
        require(msg.value >= minBid, "Lance abaixo do minimo");
        require(msg.value > highestBid, "Lance deve superar o maior lance");

        // O lance anterior fica disponível para retirada pelo antigo líder
        if (highestBidder != address(0)) {
            pendingReturns[highestBidder] += highestBid;
        }

        highestBidder = msg.sender;
        highestBid = msg.value;

        emit NewBid(msg.sender, msg.value);
    }

    /// @notice Retira os lances superados (padrão checks-effects-interactions).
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
