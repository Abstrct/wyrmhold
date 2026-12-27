import { h } from '../core/dom';
import { exactAlpha, readAlpha } from '../core/alpha';

/** Keep the cost beside the field and read the latest balance again on submit. */
export function alphaField(id: string, label: string, button: HTMLButtonElement,
  available: () => bigint, describe: (amount: bigint, balance: bigint) => string) {
  const input = h('input', { id, type: 'text', inputMode: 'decimal', autocomplete: 'off',
    value: available() >= 1_000_000n ? '1' : '', 'aria-describedby': id + '-note' });
  input.spellcheck = false;
  const stock = h('span');
  const note = h('p', { id: id + '-note', class: 'rule', role: 'status' });
  const field = h('div', { class: 'field alpha-field' }, h('label', { for: id }, label), input, note);
  const read = () => {
    const balance = available();
    const shown = exactAlpha(balance);
    if (stock.textContent !== shown) stock.textContent = shown;
    const amount = readAlpha(input.value, balance);
    const invalid = typeof amount === 'string';
    if (invalid && document.activeElement === button) input.focus({ preventScroll: true });
    input.setAttribute('aria-invalid', String(invalid && !!input.value));
    button.disabled = invalid;
    note.classList.toggle('bad', invalid && !!input.value);
    const text = invalid ? amount : describe(amount, balance);
    if (note.textContent !== text) note.textContent = text;
    return invalid ? null : amount;
  };
  input.addEventListener('input', read);
  read();
  return { field, input, read, stock };
}
