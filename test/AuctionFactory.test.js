const { expect } = require("chai");
const { ethers } = require("hardhat");
const {
  loadFixture,
  time,
} = require("@nomicfoundation/hardhat-network-helpers");
const { anyValue } = require("@nomicfoundation/hardhat-chai-matchers/withArgs");

const ONE_HOUR = 60 * 60;
const MIN_BID = ethers.parseEther("0.01");

describe("AuctionFactory + Auction", function () {
  // Fixture: implanta a factory e cria um leilão de exemplo
  async function deployFixture() {
    const [owner, seller, bidder1, bidder2, other] = await ethers.getSigners();

    const Factory = await ethers.getContractFactory("AuctionFactory");
    const factory = await Factory.deploy();
    await factory.waitForDeployment();

    await factory
      .connect(seller)
      .createAuction("Bicicleta", "Bicicleta aro 29", MIN_BID, ONE_HOUR);
    const [auctionAddr] = await factory.getAuctions();
    const auction = await ethers.getContractAt("Auction", auctionAddr);

    return { factory, auction, owner, seller, bidder1, bidder2, other };
  }

  describe("Criação de leilões (Factory)", function () {
    it("cria um leilão e emite AuctionCreated", async function () {
      const { factory, seller } = await loadFixture(deployFixture);

      await expect(
        factory
          .connect(seller)
          .createAuction("Notebook", "Notebook usado", MIN_BID, ONE_HOUR)
      )
        .to.emit(factory, "AuctionCreated")
        .withArgs(anyValue, seller.address, "Notebook", anyValue);

      const list = await factory.getAuctions();
      expect(list.length).to.equal(2);
      expect(await factory.isAuction(list[1])).to.equal(true);
    });

    it("o leilão criado guarda seller, factory e dados corretos", async function () {
      const { factory, auction, seller } = await loadFixture(deployFixture);
      expect(await auction.seller()).to.equal(seller.address);
      expect(await auction.factory()).to.equal(await factory.getAddress());
      expect(await auction.itemName()).to.equal("Bicicleta");
      expect(await auction.minBid()).to.equal(MIN_BID);
      expect(await auction.isActive()).to.equal(true);
    });

    it("reverte com nome vazio", async function () {
      const { factory, seller } = await loadFixture(deployFixture);
      await expect(
        factory.connect(seller).createAuction("", "desc", MIN_BID, ONE_HOUR)
      ).to.be.revertedWith("Nome do item obrigatorio");
    });

    it("reverte com minBid zero", async function () {
      const { factory, seller } = await loadFixture(deployFixture);
      await expect(
        factory.connect(seller).createAuction("Item", "desc", 0, ONE_HOUR)
      ).to.be.revertedWith("Lance minimo deve ser maior que zero");
    });

    it("reverte com duração inválida (menor que 1 min ou maior que 30 dias)", async function () {
      const { factory, seller } = await loadFixture(deployFixture);
      await expect(
        factory.connect(seller).createAuction("Item", "desc", MIN_BID, 59)
      ).to.be.revertedWith("Duracao deve ser entre 1 minuto e 30 dias");
      await expect(
        factory
          .connect(seller)
          .createAuction("Item", "desc", MIN_BID, 30 * 24 * ONE_HOUR + 1)
      ).to.be.revertedWith("Duracao deve ser entre 1 minuto e 30 dias");
    });
  });

  describe("Lances", function () {
    it("aceita lance válido, emite NewBid e atualiza highestBid", async function () {
      const { auction, bidder1 } = await loadFixture(deployFixture);
      const value = ethers.parseEther("0.05");

      await expect(auction.connect(bidder1).bid({ value }))
        .to.emit(auction, "NewBid")
        .withArgs(bidder1.address, value);

      expect(await auction.highestBid()).to.equal(value);
      expect(await auction.highestBidder()).to.equal(bidder1.address);
    });

    it("reverte lance abaixo do mínimo", async function () {
      const { auction, bidder1 } = await loadFixture(deployFixture);
      await expect(
        auction.connect(bidder1).bid({ value: ethers.parseEther("0.001") })
      ).to.be.revertedWith("Lance abaixo do minimo");
    });

    it("reverte lance que não supera o maior lance", async function () {
      const { auction, bidder1, bidder2 } = await loadFixture(deployFixture);
      await auction.connect(bidder1).bid({ value: ethers.parseEther("0.05") });
      await expect(
        auction.connect(bidder2).bid({ value: ethers.parseEther("0.05") })
      ).to.be.revertedWith("Lance deve superar o maior lance");
      await expect(
        auction.connect(bidder2).bid({ value: ethers.parseEther("0.02") })
      ).to.be.revertedWith("Lance deve superar o maior lance");
    });

    it("seller não pode dar lance (modifier notSeller)", async function () {
      const { auction, seller } = await loadFixture(deployFixture);
      await expect(
        auction.connect(seller).bid({ value: ethers.parseEther("0.05") })
      ).to.be.revertedWith("Vendedor nao pode dar lance");
    });

    it("reverte lance após o prazo (modifier onlyActive)", async function () {
      const { auction, bidder1 } = await loadFixture(deployFixture);
      await time.increase(ONE_HOUR + 1);
      await expect(
        auction.connect(bidder1).bid({ value: ethers.parseEther("0.05") })
      ).to.be.revertedWith("Prazo do leilao expirou");
    });
  });

  describe("Devolução de lances superados", function () {
    // Implanta um licitante de teste (contrato) com o comportamento desejado ao receber ETH
    async function deployTestBidder(mode) {
      const TestBidder = await ethers.getContractFactory("TestBidder");
      return TestBidder.deploy(mode); // 0 = aceita, 1 = recusa, 2 = consome o gás
    }

    it("lance superado é devolvido automaticamente e emite BidRefunded", async function () {
      const { auction, bidder1, bidder2 } = await loadFixture(deployFixture);
      const first = ethers.parseEther("0.05");
      const second = ethers.parseEther("0.08");

      await auction.connect(bidder1).bid({ value: first });

      // O lance de bidder2 devolve o de bidder1 na mesma transação
      const tx = auction.connect(bidder2).bid({ value: second });
      await expect(tx).to.changeEtherBalances(
        [bidder1, bidder2, auction],
        [first, -second, second - first]
      );
      await expect(tx)
        .to.emit(auction, "BidRefunded")
        .withArgs(bidder1.address, first);

      // Nada fica pendente: o contrato guarda apenas o lance vencedor
      expect(await auction.pendingReturns(bidder1.address)).to.equal(0);
      expect(await ethers.provider.getBalance(await auction.getAddress())).to.equal(second);
    });

    it("se o licitante recusa ETH, o valor vai para pendingReturns e o leilão não trava", async function () {
      const { auction, bidder2 } = await loadFixture(deployFixture);
      const rejecting = await deployTestBidder(1);
      const first = ethers.parseEther("0.05");
      const second = ethers.parseEther("0.08");

      await rejecting.bidOn(await auction.getAddress(), { value: first });

      // O novo lance é aceito mesmo com a devolução falhando
      await expect(auction.connect(bidder2).bid({ value: second }))
        .to.emit(auction, "RefundPending")
        .withArgs(await rejecting.getAddress(), first);

      expect(await auction.highestBidder()).to.equal(bidder2.address);
      expect(await auction.pendingReturns(await rejecting.getAddress())).to.equal(first);

      // Depois de passar a aceitar ETH, o contrato retira com withdraw()
      await rejecting.setMode(0);
      const tx = rejecting.withdrawFrom(await auction.getAddress());
      await expect(tx).to.changeEtherBalance(rejecting, first);
      await expect(tx)
        .to.emit(auction, "Withdrawal")
        .withArgs(await rejecting.getAddress(), first);
      expect(await auction.pendingReturns(await rejecting.getAddress())).to.equal(0);
    });

    it("licitante que consome todo o gás não impede novos lances", async function () {
      const { auction, bidder2 } = await loadFixture(deployFixture);
      const greedy = await deployTestBidder(2);
      const first = ethers.parseEther("0.05");

      await greedy.bidOn(await auction.getAddress(), { value: first });

      await expect(auction.connect(bidder2).bid({ value: ethers.parseEther("0.08") }))
        .to.emit(auction, "RefundPending")
        .withArgs(await greedy.getAddress(), first);
      expect(await auction.highestBidder()).to.equal(bidder2.address);
    });

    it("lance com gás insuficiente para a devolução reverte (não força o fallback)", async function () {
      const { auction, bidder1, bidder2 } = await loadFixture(deployFixture);
      await auction.connect(bidder1).bid({ value: ethers.parseEther("0.05") });

      await expect(
        auction.connect(bidder2).bid({ value: ethers.parseEther("0.08"), gasLimit: 90000 })
      ).to.be.reverted;
      expect(await auction.highestBidder()).to.equal(bidder1.address);
    });

    it("withdraw sem saldo pendente reverte", async function () {
      const { auction, other } = await loadFixture(deployFixture);
      await expect(auction.connect(other).withdraw()).to.be.revertedWith(
        "Nada a retirar"
      );
    });
  });

  describe("Encerramento", function () {
    it("end() antes do prazo (com lances) reverte", async function () {
      const { auction, seller, bidder1 } = await loadFixture(deployFixture);
      await auction.connect(bidder1).bid({ value: ethers.parseEther("0.05") });
      await expect(auction.connect(seller).end()).to.be.revertedWith(
        "Leilao ainda em andamento"
      );
    });

    it("end() só pode ser chamado por seller ou factory", async function () {
      const { auction, other } = await loadFixture(deployFixture);
      await time.increase(ONE_HOUR + 1);
      await expect(auction.connect(other).end()).to.be.revertedWith(
        "Apenas vendedor ou factory"
      );
    });

    it("seller pode encerrar antes do prazo se não houver lances", async function () {
      const { auction, seller } = await loadFixture(deployFixture);
      await expect(auction.connect(seller).end())
        .to.emit(auction, "AuctionEnded")
        .withArgs(ethers.ZeroAddress, 0);
      expect(await auction.ended()).to.equal(true);
    });

    it("após o prazo transfere ao seller e emite AuctionEnded", async function () {
      const { auction, seller, bidder1 } = await loadFixture(deployFixture);
      const value = ethers.parseEther("0.05");
      await auction.connect(bidder1).bid({ value });

      await time.increase(ONE_HOUR + 1);

      const tx = auction.connect(seller).end();
      await expect(tx).to.changeEtherBalances(
        [seller, auction],
        [value, -value]
      );
      await expect(tx)
        .to.emit(auction, "AuctionEnded")
        .withArgs(bidder1.address, value);

      expect(await auction.ended()).to.equal(true);
      expect(await auction.isActive()).to.equal(false);
      await expect(auction.connect(seller).end()).to.be.revertedWith(
        "Leilao ja encerrado"
      );
    });
  });

  describe("Interação factory -> leilões filhos", function () {
    it("getAuctionInfo retorna os dados lidos do leilão filho", async function () {
      const { factory, auction, seller, bidder1 } = await loadFixture(
        deployFixture
      );
      const value = ethers.parseEther("0.05");
      await auction.connect(bidder1).bid({ value });

      const info = await factory.getAuctionInfo(await auction.getAddress());
      expect(info.auctionAddress).to.equal(await auction.getAddress());
      expect(info.seller).to.equal(seller.address);
      expect(info.itemName).to.equal("Bicicleta");
      expect(info.itemDescription).to.equal("Bicicleta aro 29");
      expect(info.minBid).to.equal(MIN_BID);
      expect(info.endTime).to.equal(await auction.endTime());
      expect(info.highestBidder).to.equal(bidder1.address);
      expect(info.highestBid).to.equal(value);
      expect(info.ended).to.equal(false);
      expect(info.active).to.equal(true);
    });

    it("getAuctionInfo reverte para endereço desconhecido (onlyKnownAuction)", async function () {
      const { factory, other } = await loadFixture(deployFixture);
      await expect(factory.getAuctionInfo(other.address)).to.be.revertedWith(
        "Leilao desconhecido"
      );
    });

    it("getAllAuctionsInfo retorna os dados de todos os leilões", async function () {
      const { factory, other } = await loadFixture(deployFixture);
      await factory
        .connect(other)
        .createAuction("Violão", "Violão de nylon", MIN_BID * 2n, 2 * ONE_HOUR);

      const infos = await factory.getAllAuctionsInfo();
      expect(infos.length).to.equal(2);
      expect(infos[0].itemName).to.equal("Bicicleta");
      expect(infos[1].itemName).to.equal("Violão");
      expect(infos[1].seller).to.equal(other.address);
      expect(infos[1].minBid).to.equal(MIN_BID * 2n);
    });

    it("endExpiredAuctions encerra apenas os leilões vencidos", async function () {
      const { factory, auction, seller, bidder1, other } = await loadFixture(
        deployFixture
      );
      const value = ethers.parseEther("0.05");
      await auction.connect(bidder1).bid({ value });

      // Segundo leilão com prazo maior (3 horas)
      await factory
        .connect(other)
        .createAuction("Livro", "Livro raro", MIN_BID, 3 * ONE_HOUR);
      const [, longAddr] = await factory.getAuctions();
      const longAuction = await ethers.getContractAt("Auction", longAddr);

      await time.increase(ONE_HOUR + 1);

      const tx = factory.endExpiredAuctions();
      await expect(tx).to.emit(factory, "ExpiredAuctionsEnded").withArgs(1);
      await expect(tx)
        .to.emit(auction, "AuctionEnded")
        .withArgs(bidder1.address, value);
      await expect(tx).to.changeEtherBalance(seller, value);

      expect(await auction.ended()).to.equal(true);
      expect(await longAuction.ended()).to.equal(false);

      // Chamar de novo não encerra nada
      await expect(factory.endExpiredAuctions())
        .to.emit(factory, "ExpiredAuctionsEnded")
        .withArgs(0);
    });

    it("endAuction só pode ser chamado pelo owner", async function () {
      const { factory, auction, other } = await loadFixture(deployFixture);
      await time.increase(ONE_HOUR + 1);
      await expect(
        factory.connect(other).endAuction(await auction.getAddress())
      ).to.be.revertedWith("Apenas o owner");
    });

    it("endAuction só aceita leilões conhecidos", async function () {
      const { factory, owner, other } = await loadFixture(deployFixture);
      await expect(
        factory.connect(owner).endAuction(other.address)
      ).to.be.revertedWith("Leilao desconhecido");
    });

    it("owner encerra leilão vencido via endAuction", async function () {
      const { factory, auction, owner } = await loadFixture(deployFixture);
      await time.increase(ONE_HOUR + 1);
      await expect(factory.connect(owner).endAuction(await auction.getAddress()))
        .to.emit(auction, "AuctionEnded")
        .withArgs(ethers.ZeroAddress, 0);
      expect(await auction.ended()).to.equal(true);
    });
  });
});
