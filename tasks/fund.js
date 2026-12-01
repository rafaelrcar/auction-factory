// Tarefa auxiliar para a rede LOCAL: envia ETH de teste para qualquer endereço
// (por exemplo, sua conta da MetaMask).
// Uso: npx hardhat fund --to 0xSeuEndereco --network localhost [--amount 100]
const { task, types } = require("hardhat/config");

task("fund", "Envia ETH de teste da conta #0 para um endereço (apenas rede local)")
  .addParam("to", "Endereço que vai receber o ETH")
  .addOptionalParam("amount", "Quantidade em ETH", "100", types.string)
  .setAction(async ({ to, amount }, hre) => {
    const { ethers } = hre;
    const { chainId } = await ethers.provider.getNetwork();
    if (chainId !== 31337n) {
      throw new Error("A tarefa fund só pode ser usada na rede local (31337).");
    }
    if (!ethers.isAddress(to)) {
      throw new Error(`Endereço inválido: ${to}`);
    }

    const [funder] = await ethers.getSigners();
    const tx = await funder.sendTransaction({ to, value: ethers.parseEther(amount) });
    await tx.wait();

    const balance = await ethers.provider.getBalance(to);
    console.log(`Enviado ${amount} ETH para ${to}. Saldo atual: ${ethers.formatEther(balance)} ETH`);
  });
