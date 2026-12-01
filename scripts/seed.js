// Popula a rede LOCAL com 3 leilões de exemplo e alguns lances.
// Uso: npx hardhat run scripts/seed.js --network localhost (depois do deploy.js)
const path = require("path");
const hre = require("hardhat");

async function main() {
  const { ethers } = hre;
  const network = await ethers.provider.getNetwork();
  if (network.chainId !== 31337n) {
    throw new Error("O seed deve ser executado apenas na rede local (31337).");
  }

  const { AuctionFactory: factoryAddress } = require(path.join(
    __dirname,
    "..",
    "frontend",
    "src",
    "contracts",
    "contract-address.json"
  ));
  const code = await ethers.provider.getCode(factoryAddress);
  if (code === "0x") {
    throw new Error(
      `Nenhum contrato em ${factoryAddress}. Rode antes: npx hardhat run scripts/deploy.js --network localhost`
    );
  }

  const [, seller1, seller2, bidder1, bidder2, bidder3] =
    await ethers.getSigners();
  const factory = await ethers.getContractAt("AuctionFactory", factoryAddress);

  const samples = [
    {
      seller: seller1,
      name: "Bicicleta Caloi aro 29",
      description: "Bicicleta seminova, revisada, com capacete de brinde.",
      minBid: "0.01",
      minutes: 3,
    },
    {
      seller: seller1,
      name: "Violão Giannini",
      description: "Violão de nylon com capa. Pequeno risco na lateral.",
      minBid: "0.02",
      minutes: 30,
    },
    {
      seller: seller2,
      name: "Coleção de livros de Computação",
      description: "Tanenbaum, Cormen e Kurose. Ótimo estado.",
      minBid: "0.005",
      minutes: 120,
    },
  ];

  const auctions = [];
  for (const s of samples) {
    const tx = await factory
      .connect(s.seller)
      .createAuction(
        s.name,
        s.description,
        ethers.parseEther(s.minBid),
        s.minutes * 60
      );
    await tx.wait();
    const list = await factory.getAuctions();
    const addr = list[list.length - 1];
    auctions.push(await ethers.getContractAt("Auction", addr));
    console.log(`Leilão criado: "${s.name}" em ${addr} (${s.minutes} min)`);
  }

  const bids = [
    [0, bidder1, "0.015"],
    [0, bidder2, "0.02"],
    [1, bidder3, "0.03"],
    [2, bidder1, "0.006"],
    [2, bidder3, "0.01"],
    [2, bidder2, "0.012"],
  ];
  for (const [i, bidder, value] of bids) {
    const tx = await auctions[i]
      .connect(bidder)
      .bid({ value: ethers.parseEther(value) });
    await tx.wait();
    console.log(`Lance de ${value} ETH de ${bidder.address} no leilão #${i}`);
  }

  console.log("\nSeed concluído.");
  console.log(
    `Contas com lances superados (podem usar "Retirar lance"): ${bidder1.address}, ${bidder3.address}`
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
