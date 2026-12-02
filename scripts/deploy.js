// Implanta a AuctionFactory e exporta endereço + ABIs para o frontend.
// Uso: npx hardhat run scripts/deploy.js --network localhost | sepolia
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

const FRONTEND_CONTRACTS_DIR = path.join(
  __dirname,
  "..",
  "frontend",
  "src",
  "contracts"
);

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  if (!deployer) {
    throw new Error(
      "Nenhuma conta configurada. Na Sepolia, defina: npx hardhat vars set SEPOLIA_PRIVATE_KEY"
    );
  }
  const network = await hre.ethers.provider.getNetwork();

  console.log(`Rede: ${hre.network.name} (chainId ${network.chainId})`);
  console.log(`Conta de deploy: ${deployer.address}`);
  const balance = await hre.ethers.provider.getBalance(deployer.address);
  console.log(`Saldo: ${hre.ethers.formatEther(balance)} ETH`);

  const Factory = await hre.ethers.getContractFactory("AuctionFactory");
  const factory = await Factory.deploy();
  await factory.waitForDeployment();
  const address = await factory.getAddress();

  // Bloco do deploy: o frontend busca eventos antigos a partir dele (ex.: "Meus lances")
  const receipt = await factory.deploymentTransaction().wait();
  const deployBlock = receipt.blockNumber;

  console.log(`AuctionFactory implantada em: ${address} (bloco ${deployBlock})`);

  saveFrontendFiles(address, Number(network.chainId), deployBlock);
}

function saveFrontendFiles(factoryAddress, chainId, deployBlock) {
  fs.mkdirSync(FRONTEND_CONTRACTS_DIR, { recursive: true });

  fs.writeFileSync(
    path.join(FRONTEND_CONTRACTS_DIR, "contract-address.json"),
    JSON.stringify({ AuctionFactory: factoryAddress, chainId, deployBlock }, null, 2) + "\n"
  );

  for (const name of ["AuctionFactory", "Auction"]) {
    const artifact = hre.artifacts.readArtifactSync(name);
    fs.writeFileSync(
      path.join(FRONTEND_CONTRACTS_DIR, `${name}.json`),
      JSON.stringify({ abi: artifact.abi }, null, 2) + "\n"
    );
  }

  console.log(`Endereço e ABIs salvos em ${FRONTEND_CONTRACTS_DIR}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
