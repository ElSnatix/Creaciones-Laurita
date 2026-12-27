import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { AUDIENCES, CATEGORIES, possibleFilters, sizesFor } from '../lib/catalog';

export function Filters() {
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(false);
  const chosen = possibleFilters(params);
  const category = chosen.get('categoria');
  const groups = [
    { param: 'categoria', title: 'Categoría', all: 'Todo', options: CATEGORIES },
    { param: 'para', title: 'Para', all: 'Todas', options: AUDIENCES },
    { param: 'talla', title: 'Talla', all: 'Todas', options: sizesFor(category, chosen.get('para')) },
  ];
  const choose = (param: string, value: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(param, value);
        else next.delete(param);
        // What the new choice makes impossible is cleared.
        return possibleFilters(next);
      },
      { replace: true, preventScrollReset: true },
    );
  return (
    <div className={`filters ${open ? 'is-open' : ''}`}>
      <button className="filters-toggle" aria-expanded={open} aria-controls="filtros" onClick={() => setOpen(!open)}>
        Filtrar productos
      </button>
      <form id="filtros" aria-label="Filtros">
        {groups.map(({ param, title, all, options }) => (
          <fieldset key={param}>
            <legend>{title}</legend>
            <div className="options">
              {['', ...options].map((value) => (
                <label key={value}>
                  <input
                    type="radio"
                    name={param}
                    value={value}
                    checked={(chosen.get(param) ?? '') === value}
                    // Sets have no baby sizes.
                    disabled={value === 'Bebé' && category === 'Conjuntos'}
                    onChange={() => choose(param, value)}
                  />
                  <span>{value || all}</span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </form>
    </div>
  );
}
