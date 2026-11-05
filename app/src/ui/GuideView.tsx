import type { Design } from '../geometry/build';
import type { CaseConfig } from '../model/config';
import { buildSteps } from '../model/guide';

export function GuideView({ cfg, design }: { cfg: CaseConfig; design: Design }) {
  const steps = buildSteps(cfg, design);
  return (
    <div className="output guide">
      <section>
        <h2>Shopping list</h2>
        <p className="estimate">
          {design.sheets.length > 0
            ? `${design.sheets.filter((sh) => !sh.flip).length} sheet${design.sheets.filter((sh) => !sh.flip).length === 1 ? '' : 's'} · ${((design.estimates.cutLength ?? 0) / 1000).toFixed(1)} m of cutting`
            : `About ${Math.round(design.estimates.filamentGrams ?? 0)} g of filament`}
        </p>
        <table className="parts">
          <thead>
            <tr><th>Qty</th><th>Item</th><th>Note</th></tr>
          </thead>
          <tbody>
            {design.bom.map((b, i) => (
              <tr key={i}>
                <td className="qty">{b.qty ?? '—'}</td>
                <td>{b.item}</td>
                <td className="muted">{b.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section>
        <h2>Assembly</h2>
        <ol className="steps">
          {steps.map((s, i) => <li key={i}>{s}</li>)}
        </ol>
      </section>
    </div>
  );
}
