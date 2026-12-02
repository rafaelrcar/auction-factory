// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @dev Contrato usado SOMENTE nos testes: simula licitantes que recusam
///      ou consomem todo o gás ao receber ETH (para testar a devolução com fallback).
interface IAuctionBid {
    function bid() external payable;
    function withdraw() external;
}

contract TestBidder {
    enum Mode {
        Accept, // aceita ETH normalmente
        Reject, // reverte ao receber ETH
        BurnGas // consome todo o gás recebido
    }

    Mode public mode;

    constructor(Mode _mode) {
        mode = _mode;
    }

    function setMode(Mode _mode) external {
        mode = _mode;
    }

    function bidOn(address auction) external payable {
        IAuctionBid(auction).bid{value: msg.value}();
    }

    function withdrawFrom(address auction) external {
        IAuctionBid(auction).withdraw();
    }

    receive() external payable {
        if (mode == Mode.Reject) revert("Recuso ETH");
        if (mode == Mode.BurnGas) {
            while (true) {}
        }
    }
}
