require("@nomicfoundation/hardhat-toolbox");
const { vars } = require("hardhat/config");
require("./tasks/fund"); // npx hardhat fund --to 0x... --network localhost

// As chaves NUNCA ficam no código: são lidas das variáveis de configuração do Hardhat.
// Para definir: npx hardhat vars set INFURA_API_KEY  /  npx hardhat vars set SEPOLIA_PRIVATE_KEY
const INFURA_API_KEY = vars.get("INFURA_API_KEY", "");
const SEPOLIA_PRIVATE_KEY = normalizePrivateKey(
  vars.get("SEPOLIA_PRIVATE_KEY", "")
);

// Aceita a chave com ou sem "0x". Se for inválida, só avisa (sem mostrar a chave),
// para não impedir o uso da rede local (npx hardhat node / test).
function normalizePrivateKey(raw) {
  const key = raw.trim();
  if (!key) return "";
  const withPrefix = key.startsWith("0x") ? key : `0x${key}`;
  if (/^0x[0-9a-fA-F]{64}$/.test(withPrefix)) return withPrefix;
  console.warn(
    `Aviso: SEPOLIA_PRIVATE_KEY inválida (${key.length} caracteres; esperado 64 hexadecimais). ` +
      "Redefina com: npx hardhat vars set SEPOLIA_PRIVATE_KEY"
  );
  return "";
}

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: { enabled: true, runs: 200 },
      // viaIR evita "stack too deep" ao montar a struct com muitos campos
      viaIR: true,
    },
  },
  networks: {
    hardhat: {
      chainId: 31337,
    },
    localhost: {
      url: "http://127.0.0.1:8545",
      chainId: 31337,
    },
    sepolia: {
      url: `https://sepolia.infura.io/v3/${INFURA_API_KEY}`,
      accounts: SEPOLIA_PRIVATE_KEY ? [SEPOLIA_PRIVATE_KEY] : [],
      chainId: 11155111,
    },
  },
};
