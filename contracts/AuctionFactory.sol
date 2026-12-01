// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Auction, AuctionInfo} from "./Auction.sol";

/// @title AuctionFactory
/// @notice Contrato principal: cria leilões (Contract Factory) e interage com eles.
contract AuctionFactory {
    uint256 public constant MIN_DURATION = 1 minutes;
    uint256 public constant MAX_DURATION = 30 days;

    address public immutable owner;

    /// @notice Endereços de todos os leilões criados por esta factory.
    address[] public auctions;
    mapping(address => bool) public isAuction;

    event AuctionCreated(
        address indexed auction,
        address indexed seller,
        string itemName,
        uint256 endTime
    );
    event ExpiredAuctionsEnded(uint256 count);

    // ---------------------------------------------------------------------
    // Modifiers
    // ---------------------------------------------------------------------

    /// @dev Somente o dono da factory.
    modifier onlyOwner() {
        require(msg.sender == owner, "Apenas o owner");
        _;
    }

    /// @dev O endereço precisa ser um leilão criado por esta factory.
    modifier onlyKnownAuction(address auction) {
        require(isAuction[auction], "Leilao desconhecido");
        _;
    }

    constructor() {
        owner = msg.sender;
    }

    /// @notice Cria um novo contrato Auction, tendo o chamador como vendedor.
    function createAuction(
        string calldata itemName,
        string calldata itemDescription,
        uint256 minBid,
        uint256 durationSeconds
    ) external returns (address) {
        require(bytes(itemName).length > 0, "Nome do item obrigatorio");
        require(minBid > 0, "Lance minimo deve ser maior que zero");
        require(
            durationSeconds >= MIN_DURATION && durationSeconds <= MAX_DURATION,
            "Duracao deve ser entre 1 minuto e 30 dias"
        );

        // Contract Factory: criação de um novo contrato
        Auction auction = new Auction(
            msg.sender,
            itemName,
            itemDescription,
            minBid,
            durationSeconds
        );

        address addr = address(auction);
        auctions.push(addr);
        isAuction[addr] = true;

        // Interação com o filho: lê o endTime calculado pelo próprio leilão
        emit AuctionCreated(addr, msg.sender, itemName, auction.endTime());
        return addr;
    }

    /// @notice Lista os endereços de todos os leilões.
    function getAuctions() external view returns (address[] memory) {
        return auctions;
    }

    /// @notice Quantidade de leilões criados.
    function getAuctionsCount() external view returns (uint256) {
        return auctions.length;
    }

    /// @notice Lê os dados de um leilão chamando o contrato filho.
    function getAuctionInfo(
        address auction
    ) external view onlyKnownAuction(auction) returns (AuctionInfo memory) {
        return Auction(auction).getInfo();
    }

    /// @notice Lê os dados de todos os leilões chamando cada contrato filho.
    function getAllAuctionsInfo() external view returns (AuctionInfo[] memory) {
        uint256 len = auctions.length;
        AuctionInfo[] memory infos = new AuctionInfo[](len);
        for (uint256 i = 0; i < len; i++) {
            infos[i] = Auction(auctions[i]).getInfo();
        }
        return infos;
    }

    /// @notice Encerra todos os leilões cujo prazo venceu e que ainda não foram encerrados.
    /// @dev Qualquer pessoa pode chamar: só afeta leilões já vencidos.
    function endExpiredAuctions() external returns (uint256 count) {
        uint256 len = auctions.length;
        for (uint256 i = 0; i < len; i++) {
            Auction auction = Auction(auctions[i]);
            // Interação com o filho: consulta o estado e chama end()
            if (!auction.ended() && block.timestamp >= auction.endTime()) {
                // try/catch: uma falha isolada não impede o encerramento dos demais
                try auction.end() {
                    count++;
                } catch {}
            }
        }
        emit ExpiredAuctionsEnded(count);
    }

    /// @notice Permite ao owner encerrar um leilão específico (respeitando as regras do leilão).
    function endAuction(
        address auction
    ) external onlyOwner onlyKnownAuction(auction) {
        Auction(auction).end();
    }
}
