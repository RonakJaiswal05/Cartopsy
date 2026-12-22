/** The settings panel, built from a section's schema the way Shopify's theme editor builds it. */
import { useId, useState, type ReactNode } from 'react';
import { contrast, parseColor } from '../liquid/color.ts';
import type { RawProduct } from '../liquid/objects.ts';
import { isVisible, newBlock, type BlockInstance, type SectionInstance, type SectionSchema, type Setting } from '../liquid/schema.ts';
import type { StudioShop } from '../studio/preview.ts';

type Values = Record<string, unknown>;
export default function SchemaForm({ schema, instance, shop, onChange, openBlock, setOpenBlock, noBlocks }: {
  schema: SectionSchema; instance: SectionInstance; shop: StudioShop; onChange: (next: SectionInstance) => void; openBlock: string | null; setOpenBlock: (id: string | null) => void; noBlocks?: boolean;
}) {
  const [said, say] = useState('');
  const blocks = instance.blocks;
  const setBlocks = (next: BlockInstance[]) => onChange({ ...instance, blocks: next });
  const max = schema.max_blocks ?? 50;
  const nameOf = (b: BlockInstance) => schema.blocks?.find((x) => x.type === b.type)?.name ?? b.type;
  const titleOf = (b: BlockInstance) => {
    const def = schema.blocks?.find((x) => x.type === b.type);
    const s = def?.settings?.find((x) => ['text', 'inline_richtext', 'richtext', 'product'].includes(x.type) && b.settings[x.id!]);
    const v = s && String(b.settings[s.id!]);
    return v ? (s.type === 'product' ? shop.products.find((p) => p.handle === v)?.title ?? v : v.replace(/<[^>]*>/g, '')) : nameOf(b);
  };
  const move = (i: number, by: number) => {
    const next = [...blocks], [b] = next.splice(i, 1);
    next.splice(i + by, 0, b);
    setBlocks(next);
    say(`${titleOf(b)} moved to position ${i + by + 1} of ${blocks.length}`);
    requestAnimationFrame(() => (document.querySelector(`[data-block="${b.id}"] .blk__${by < 0 ? 'up' : 'down'}:not(:disabled), [data-block="${b.id}"] .blk__open`) as HTMLElement)?.focus());
  };
  return (
    <div className="schema">
      {!noBlocks && schema.blocks && schema.blocks.length > 0 && (
        <section className="blocks">
          <h3>Blocks</h3>
          <ol role="list">
            {blocks.map((b, i) => {
              const def = schema.blocks!.find((x) => x.type === b.type), open = openBlock === b.id;
              return (
                <li key={b.id} data-block={b.id} className={open ? 'open' : ''}>
                  <div className="blk">
                    <button type="button" className="blk__open" aria-expanded={open} onClick={() => setOpenBlock(open ? null : b.id)}>{titleOf(b)}</button>
                    <button type="button" className="icon blk__up" aria-label={`Move ${titleOf(b)} up`} disabled={i === 0} onClick={() => move(i, -1)}><Arrow up /></button>
                    <button type="button" className="icon blk__down" aria-label={`Move ${titleOf(b)} down`} disabled={i === blocks.length - 1} onClick={() => move(i, 1)}><Arrow /></button>
                    <button type="button" className="icon" aria-label={`Remove ${titleOf(b)}`} onClick={() => { setBlocks(blocks.filter((x) => x.id !== b.id)); say(`${titleOf(b)} removed`); }}><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.8" /></svg></button>
                  </div>
                  {open && def && <Settings settings={def.settings} values={b.settings} section={instance.settings} block={b.settings} shop={shop} onChange={(id, v) => setBlocks(blocks.map((x) => (x.id === b.id ? { ...x, settings: { ...x.settings, [id]: v } } : x)))} />}
                </li>
              );
            })}
          </ol>
          <div className="row">{schema.blocks.map((def) => { const n = blocks.filter((b) => b.type === def.type).length, full = blocks.length >= max || (def.limit != null && n >= def.limit); return <button type="button" key={def.type} className="btn quiet small" disabled={full} onClick={() => { const b = newBlock(schema, def.type); setBlocks([...blocks, b]); setOpenBlock(b.id); }}>{full ? `${def.name}: limit reached` : `Add ${def.name?.toLowerCase()}`}</button>; })}</div>
          <p className="sr" role="status">{said}</p>
        </section>
      )}
      <Settings settings={schema.settings} values={instance.settings} section={instance.settings} shop={shop} onChange={(id, v) => onChange({ ...instance, settings: { ...instance.settings, [id]: v } })} />
    </div>
  );
}
const Arrow = ({ up }: { up?: boolean }) => <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d={up ? 'M3 10l5-5 5 5' : 'M3 6l5 5 5-5'} fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>;

function Settings({ settings = [], values, section, block, shop, onChange }: { settings?: Setting[]; values: Values; section: Values; block?: Values; shop: StudioShop; onChange: (id: string, v: unknown) => void }) {
  return <div className="settings">{settings.map((s, i) => (isVisible(s, section, block) ? <Input key={s.id ?? `${s.type}${i}`} s={s} value={s.id ? values[s.id] : undefined} values={values} shop={shop} onChange={(v) => s.id && onChange(s.id, v)} /> : null))}</div>;
}

const PAIRS: Record<string, string> = { text: 'background', button_text: 'button', accent_text: 'accent' };
function Input({ s, value, values, shop, onChange }: { s: Setting; value: unknown; values: Values; shop: StudioShop; onChange: (v: unknown) => void }) {
  const id = useId();
  if (s.type === 'header') return <h3>{s.content}</h3>;
  if (s.type === 'paragraph') return <p className="note">{s.content}</p>;
  const info = s.info ? <small id={`${id}i`}>{s.info.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')}</small> : null;
  const common = { id, 'aria-describedby': s.info ? `${id}i` : undefined };
  const row = (control: ReactNode, extra?: ReactNode) => <div className={`set set--${s.type}`}><label htmlFor={id}>{s.label}</label>{control}{extra}{info}</div>;
  const str = value == null ? '' : String(value);
  switch (s.type) {
    case 'checkbox': return <div className="set set--checkbox"><label><input type="checkbox" {...common} checked={value === true} onChange={(e) => onChange(e.target.checked)} /> {s.label}</label>{info}</div>;
    case 'range': return row(<span className="rng"><input type="range" style={{ '--p': `${((Number(value ?? s.min) - Number(s.min)) / (Number(s.max) - Number(s.min) || 1)) * 100}%` } as React.CSSProperties} {...common} min={s.min} max={s.max} step={s.step} value={Number(value ?? s.min)} onChange={(e) => onChange(Number(e.target.value))} /><output htmlFor={id}>{str}{s.unit ? ` ${s.unit}` : ''}</output></span>);
    case 'select': case 'radio': case 'text_alignment': {
      const few = s.options ?? ['left', 'center', 'right'].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) }));
      if (few.length <= 3 && few.every((o) => o.label.length <= 14)) return <fieldset className="set" aria-describedby={common['aria-describedby']}><legend>{s.label}</legend><div className="seg">{few.map((o) => <label key={o.value}><input type="radio" name={id} checked={str === o.value} onChange={() => onChange(o.value)} />{o.label}</label>)}</div>{info}</fieldset>;
      return row(<select {...common} value={str} onChange={(e) => onChange(e.target.value)}>{few.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>);
    }
    case 'color': {
      const pair = s.id && PAIRS[s.id] && parseColor(values[PAIRS[s.id]]), own = parseColor(value);
      const ratio = pair && own ? contrast(own, pair) : null;
      return row(<span className="clr"><input type="color" aria-label={`${s.label}, pick a colour`} value={own ? own.toString().slice(0, 7) : '#ffffff'} onChange={(e) => onChange(e.target.value)} /><input type="text" {...common} value={str} placeholder="None" spellCheck={false} onChange={(e) => onChange(e.target.value || null)} aria-invalid={!!str && !own} /></span>,
        ratio != null && ratio < 4.5 ? <small className="warn" role="status">Contrast is {(Math.floor(ratio * 10) / 10).toFixed(1)} to 1. Text needs 4.5 to be easy to read.</small> : null);
    }
    case 'number': return row(<input type="number" {...common} value={str} onChange={(e) => onChange(e.target.value === '' ? null : e.target.valueAsNumber)} />);
    case 'textarea': case 'liquid': case 'html': return row(<textarea rows={3} {...common} value={str} placeholder={s.placeholder} onChange={(e) => onChange(e.target.value)} />);
    case 'richtext': return row(<textarea rows={3} {...common} value={fromHtml(str)} onChange={(e) => onChange(toHtml(e.target.value))} />, <small>A blank line starts a new paragraph. **Bold** and [links](https://…) work.</small>);
    case 'inline_richtext': return row(<input type="text" {...common} value={fromHtml(str)} onChange={(e) => onChange(inline(e.target.value))} />);
    case 'product': return row(<ProductSelect id={id} products={shop.products} value={str} onChange={(v) => onChange(v || null)} />);
    case 'product_list': { const list = Array.isArray(value) ? (value as string[]) : []; const max = s.limit ?? 50; return <fieldset className="set"><legend>{s.label}</legend>{list.map((h, i) => <span className="clr" key={h + i}><ProductSelect label={`${s.label} ${i + 1}`} products={shop.products} value={h} onChange={(v) => onChange(v ? list.map((x, j) => (j === i ? v : x)) : list.filter((_, j) => j !== i))} /></span>)}{list.length < max && <ProductSelect label="Add a product" empty="Add a product" products={shop.products.filter((p) => !list.includes(p.handle))} value="" onChange={(v) => v && onChange([...list, v])} />}{info}</fieldset>; }
    case 'image_picker': { const images = shop.products.flatMap((p) => p.images.map((im, i) => ({ src: im.src, name: `${p.title}${p.images.length > 1 ? `, picture ${i + 1}` : ''}` }))).slice(0, 60); return row(<select {...common} value={str} onChange={(e) => onChange(e.target.value || null)}><option value="">No picture</option>{images.map((im) => <option key={im.src} value={im.src}>{im.name}</option>)}</select>); }
    default: return row(<input type="text" {...common} value={str} placeholder={s.placeholder} onChange={(e) => onChange(e.target.value)} />);
  }
}
const ProductSelect = ({ id, label, products, value, onChange, empty = 'No product' }: { id?: string; label?: string; products: RawProduct[]; value: string; onChange: (v: string) => void; empty?: string }) =>
  <select id={id} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}><option value="">{empty}</option>{products.map((p) => <option key={p.handle} value={p.handle}>{p.title}</option>)}</select>;

/* Rich text is edited as a small, safe subset of Markdown and stored as the HTML Shopify expects. */
const esc = (s: string) => s.replace(/&(?!(amp|lt|gt|quot|#39);)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const inline = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>').replace(/\[([^\]]+)\]\(((?:https?:\/\/|\/|#|mailto:)[^)\s]*)\)/g, '<a href="$2">$1</a>');
export const toHtml = (s: string) => (s ? s.split(/\n{2,}/).map((p) => `<p>${inline(p)}</p>`).join('') : '');
export const fromHtml = (s: string) => s.replace(/<\/p>\s*<p>/g, '\n\n').replace(/<\/?p>/g, '').replace(/<strong>(.*?)<\/strong>/g, '**$1**').replace(/<em>(.*?)<\/em>/g, '*$1*').replace(/<a href="([^"]*)"[^>]*>(.*?)<\/a>/g, '[$2]($1)').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
