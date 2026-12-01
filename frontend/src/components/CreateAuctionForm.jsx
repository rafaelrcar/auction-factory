import { useState } from "react";

const EMPTY = { name: "", description: "", minBid: "0.01", minutes: "10" };

/** Formulário que chama createAuction() da factory. */
export default function CreateAuctionForm({ onCreate, disabled }) {
  const [form, setForm] = useState(EMPTY);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const update = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setError("");

    // Validações locais (as mesmas regras do contrato, para feedback imediato)
    const minutes = Number(form.minutes);
    if (!form.name.trim()) return setError("Informe o nome do item.");
    if (!(Number(form.minBid) > 0)) return setError("O lance mínimo deve ser maior que zero.");
    if (!(minutes >= 1 && minutes <= 30 * 24 * 60))
      return setError("A duração deve ser entre 1 minuto e 30 dias (43200 min).");

    setSending(true);
    const ok = await onCreate({ ...form, name: form.name.trim() });
    setSending(false);
    if (ok) setForm(EMPTY);
  };

  return (
    <form className="panel form" onSubmit={submit}>
      <h2>Criar leilão</h2>

      <label>
        Nome do item
        <input value={form.name} onChange={update("name")} placeholder="Ex.: Bicicleta aro 29" maxLength={80} />
      </label>

      <label>
        Descrição
        <textarea
          value={form.description}
          onChange={update("description")}
          placeholder="Estado, detalhes, forma de entrega..."
          rows={3}
          maxLength={500}
        />
      </label>

      <div className="row">
        <label>
          Lance mínimo (ETH)
          <input type="number" min="0" step="any" value={form.minBid} onChange={update("minBid")} />
        </label>
        <label>
          Duração (minutos)
          <input type="number" min="1" max="43200" step="1" value={form.minutes} onChange={update("minutes")} />
        </label>
      </div>

      {error && <p className="form-error">{error}</p>}

      <button className="btn btn-primary btn-block" type="submit" disabled={disabled || sending}>
        {sending ? "Criando..." : "Criar leilão"}
      </button>
    </form>
  );
}
