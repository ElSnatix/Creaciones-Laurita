import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { AUDIENCES, CATEGORIES, COLORS, SIZES } from '../lib/catalog';

const GROUPS = [
  { param: 'categoria', title: 'Categoría', all: 'Todo', options: CATEGORIES },
  { param: 'para', title: 'Para', all: 'Todas', options: AUDIENCES },
  { param: 'talla', title: 'Talla', all: 'Todas', options: SIZES.map(String) },
  { param: 'color', title: 'Color', all: 'Todos', options: Object.keys(COLORS) },
];

export function Filters() {
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(false);
  const choose = (param: string, value: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(param, value);
        else next.delete(param);
        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  return (
    <div className={`filters ${open ? 'is-open' : ''}`}>
      <button className="filters-toggle" aria-expanded={open} aria-controls="filtros" onClick={() => setOpen(!open)}>
        Filtrar productos
      </button>
      <form id="filtros" aria-label="Filtros">
        {GROUPS.map(({ param, title, all, options }) => (
          <fieldset key={param}>
            <legend>{title}</legend>
            <div className="options">
              {['', ...options].map((value) => (
                <label key={value}>
                  <input type="radio" name={param} value={value} checked={(params.get(param) ?? '') === value} onChange={() => choose(param, value)} />
                  <span>
                    {param === 'color' && value && <i style={{ background: COLORS[value] }} />}
                    {value || all}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </form>
    </div>
  );
}
