import { keycodeLabel } from '@/lib/keyboard-layout';
import { compareKeyboardSnapshot, type KeyboardSnapshot, type KeyboardMatrix } from '@/lib/keyboard-snapshot';

export function KeyboardSnapshotComparison({
  snapshot,
  filename,
  readback,
  model,
  layer,
  onLayer,
  onRemove,
  updating,
  en
}: {
  snapshot: KeyboardSnapshot;
  filename: string;
  readback: KeyboardMatrix;
  model: string;
  layer: number;
  onLayer: (layer: number) => void;
  onRemove: () => void;
  updating: boolean;
  en: boolean;
}) {
  const l = (zh: string, english: string) => (en ? english : zh);
  const comparison = updating ? null : compareKeyboardSnapshot(snapshot, readback);
  const selectedLayer = Math.min(layer, snapshot.layerCount - 1);
  const differences = comparison?.differences[selectedLayer] ?? [];
  const shape = (map: KeyboardMatrix) => `${map.layerCount} × ${map.matrix.rows} × ${map.matrix.cols}`;
  const value = (code: number) => {
    const label = keycodeLabel(code);
    const hex = `0x${code.toString(16).toUpperCase().padStart(4, '0')}`;
    return label === hex ? hex : `${label} · ${hex}`;
  };
  return (
    <section className="kw-comparison" aria-label={l('已保存文件的比较', 'Saved file comparison')}>
      <div className="kw-section-heading">
        <h2>{l('已保存文件的比较', 'Saved file comparison')}</h2>
        <button type="button" className="kw-text-button" onClick={onRemove}>
          {l('移除比较', 'Remove comparison')}
        </button>
      </div>
      <p>
        {filename} · {snapshot.name}
      </p>
      <p>
        {snapshot.kind === 'local-keyboard-demo' ? (
          <strong>{l('演示文件 — 模拟数值', 'Demo file — simulated values')}</strong>
        ) : (
          l(
            `文件类型：${snapshot.kind === 'vial-keymap-readback' ? 'Vial' : 'VIA'} 读取结果`,
            `File type: ${snapshot.kind === 'vial-keymap-readback' ? 'Vial' : 'VIA'} readback`
          )
        )}
      </p>
      <p>
        {l('已保存文件', 'Saved file')}: {shape(snapshot)} ·{' '}
        {l('编辑器中显示的读取结果', 'Readback shown in editor')}: {model} · {shape(readback)}
      </p>
      <p className="kw-comparison-note">
        {l(
          '比较相同矩阵坐标的数值。文件不能证明这是同一键盘或固件。外部修改在点击“重新读取”后显示。',
          'Compares numerical values at matching matrix coordinates. The file does not establish that this is the same keyboard or firmware. External changes appear after you use Refresh.'
        )}
      </p>
      {updating ? (
        <p role="status">{l('正在更新编辑器读取结果…', 'Updating editor readback…')}</p>
      ) : !comparison ? (
        <p role="status">{l('这些矩阵尺寸无法比较。', 'These matrix sizes cannot be compared.')}</p>
      ) : (
        <>
          <p role="status">
            {l(
              `${comparison.total} 个矩阵位置中有 ${comparison.count} 个不同，共 ${snapshot.layerCount} 层。`,
              `${comparison.count} of ${comparison.total} matrix positions differ across ${snapshot.layerCount} layers.`
            )}
          </p>
          <label className="kw-comparison-filter">
            {l('比较层', 'Comparison layer')}
            <select value={selectedLayer} onChange={event => onLayer(Number(event.target.value))}>
              {comparison.differences.map((items, index) => (
                <option key={index} value={index}>
                  {l(
                    `层 ${index} · ${items.length} 个不同`,
                    `Layer ${index} · ${items.length} ${items.length === 1 ? 'difference' : 'differences'}`
                  )}
                </option>
              ))}
            </select>
          </label>
          {!comparison.count ? (
            <p>
              {l(
                `这 ${comparison.total} 个矩阵位置没有数值差异。`,
                `No numerical differences in these ${comparison.total} matrix positions.`
              )}
            </p>
          ) : !differences.length ? (
            <p>
              {l(
                `层 ${selectedLayer} 无差异；其他层有 ${comparison.count} 个。`,
                `No differences on layer ${selectedLayer}; ${comparison.count} on other layers.`
              )}
            </p>
          ) : (
            <div
              className="kw-comparison-table"
              tabIndex={0}
              aria-label={l('数值差异，可横向滚动', 'Numerical differences, scroll horizontally if needed')}
            >
              <table>
                <thead>
                  <tr>
                    {[
                      l('层', 'Layer'),
                      l('行', 'Row'),
                      l('列', 'Column'),
                      l('已保存文件', 'Saved file'),
                      l('编辑器中显示的读取结果', 'Readback shown in editor')
                    ].map(label => (
                      <th scope="col" key={label}>
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {differences.map(item => (
                    <tr key={`${item.row}:${item.col}`}>
                      <td>{item.layer}</td>
                      <td>{item.row}</td>
                      <td>{item.col}</td>
                      <td>{value(item.saved)}</td>
                      <td>{value(item.readback)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
