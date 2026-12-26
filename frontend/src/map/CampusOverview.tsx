/**
 * Interactive TED University campus overview (inspired by the 491 prototype):
 * schematic SVG of all 10 blocks + building directory. Tapping D Block opens its live indoor map;
 * tapping any other block previews its faculties and key places.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, focus, SectionLabel } from '../components/ui';
import { Icon } from '../components/Icon';
import { CAMPUS_BUILDINGS, type CampusBuilding } from '../data/campusOverview';

export function CampusOverview({
  onOpenBlock,
  hasPosition,
}: {
  onOpenBlock: (blockId: string) => void;
  hasPosition?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const tr = i18n.language.startsWith('tr');
  const [selected, setSelected] = useState<CampusBuilding | null>(null);

  const pick = (b: CampusBuilding) => {
    if (b.indoorMap) onOpenBlock(b.id);
    else setSelected((cur) => (cur?.id === b.id ? null : b));
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-hidden rounded-[14px] border border-line bg-card">
        <svg viewBox="0 0 420 300" className="h-44 w-full" role="group" aria-label={t('map.campusAria')}>
          <rect x="0" y="0" width="420" height="58" fill="rgba(255,255,255,0.025)" />
          <text x="210" y="21" textAnchor="middle" fill="#8e97ac" fontFamily="JetBrains Mono, monospace" fontSize="8">
            {t('map.northStreet')}
          </text>
          <rect x="0" y="272" width="420" height="28" fill="rgba(255,255,255,0.025)" />
          <text x="210" y="287" textAnchor="middle" fill="#8e97ac" fontFamily="JetBrains Mono, monospace" fontSize="8">
            {t('map.southStreet')}
          </text>

          {[
            { x: 58, label: t('map.aksuEntrance') },
            { x: 225, label: t('map.incesuEntrance') },
          ].map((e) => (
            <g key={e.x}>
              <line x1={e.x} y1="58" x2={e.x} y2="72" stroke="#22c55e" strokeWidth="1" strokeDasharray="2 1" />
              <text x={e.x} y="69" textAnchor="middle" fill="#4ade80" fontFamily="JetBrains Mono, monospace" fontSize="7">
                {e.label}
              </text>
            </g>
          ))}

          {CAMPUS_BUILDINGS.map((b) => {
            const active = selected?.id === b.id;
            return (
              <g
                key={b.id}
                role="button"
                tabIndex={0}
                aria-label={`${tr ? b.nameTr : b.name} — ${tr ? b.descTr : b.desc}`}
                onClick={() => pick(b)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    pick(b);
                  }
                }}
                className="cursor-pointer outline-none"
              >
                <rect
                  x={b.svg.x}
                  y={b.svg.y}
                  width={b.svg.w}
                  height={b.svg.h}
                  rx={5}
                  fill={active || b.indoorMap ? `${b.color}38` : `${b.color}20`}
                  stroke={b.color}
                  strokeWidth={active || b.indoorMap ? 1.8 : 1}
                />
                <text
                  x={b.svg.x + b.svg.w / 2}
                  y={b.svg.y + b.svg.h / 2 - 2}
                  textAnchor="middle"
                  fill="#f0f2f5"
                  fontFamily="JetBrains Mono, monospace"
                  fontSize="12"
                  fontWeight="700"
                >
                  {b.id}
                </text>
                <text
                  x={b.svg.x + b.svg.w / 2}
                  y={b.svg.y + b.svg.h / 2 + 10}
                  textAnchor="middle"
                  fill={b.indoorMap ? '#fca5a5' : '#94a3b8'}
                  fontFamily="Inter, sans-serif"
                  fontSize="7"
                  fontWeight={b.indoorMap ? '700' : '500'}
                >
                  {b.indoorMap ? t('map.liveShort') : tr ? 'Blok' : 'Block'}
                </text>
              </g>
            );
          })}

          {hasPosition && (
            <g>
              <circle cx="95" cy="212" r="9" fill="#22c55e" opacity="0.22" />
              <circle cx="95" cy="212" r="4.5" fill="#22c55e" />
              <text x="95" y="229" textAnchor="middle" fill="#4ade80" fontFamily="JetBrains Mono, monospace" fontSize="7" fontWeight="700">
                {t('map.youShort')}
              </text>
            </g>
          )}
        </svg>
        <p className="border-t border-line px-3 py-2 font-mono text-[11px] text-text2">{t('map.campusTapHint')}</p>
      </div>

      {selected && (
        <section aria-live="polite" className="rounded-2xl border border-lineHi bg-card p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-mono text-sm font-bold text-text"
                style={{ backgroundColor: `${selected.color}26`, border: `1px solid ${selected.color}` }}
              >
                {selected.id}
              </span>
              <div>
                <h2 className="text-[15px] font-bold">{tr ? selected.nameTr : selected.name}</h2>
                <p className="text-[12px] text-text2">{tr ? selected.descTr : selected.desc}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelected(null)}
              aria-label={t('common.cancel')}
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-bg2 text-text2 hover:text-text ${focus}`}
            >
              <Icon name="x" size={15} />
            </button>
          </div>
          <ul className="mt-3 flex flex-wrap gap-1.5">
            {(tr ? selected.highlightsTr : selected.highlights).map((item) => (
              <li key={item} className="rounded-lg border border-line bg-bg2 px-2.5 py-1 text-[11.5px] text-text2">
                {item}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[12px] text-text3">{t('map.indoorSoon')}</p>
          <Button variant="secondary" className="mt-3 w-full" onClick={() => onOpenBlock('D')}>
            <Icon name="map" size={15} />
            {t('map.openDBlock')}
          </Button>
        </section>
      )}

      <section aria-labelledby="campus-dir-h" className="flex flex-col gap-2">
        <SectionLabel>
          <span id="campus-dir-h">{t('map.allBuildings')}</span>
        </SectionLabel>
        <ul className="flex flex-col gap-2">
          {CAMPUS_BUILDINGS.map((b) => (
            <li key={b.id}>
              <button
                type="button"
                onClick={() => pick(b)}
                className={`flex min-h-touch w-full items-center gap-3 rounded-[13px] border px-3 py-2.5 text-left transition-colors hover:bg-cardHi ${focus} ${
                  selected?.id === b.id ? 'border-lineHi bg-cardHi' : 'border-line bg-card'
                }`}
              >
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-mono text-[13px] font-bold text-text"
                  style={{ backgroundColor: `${b.color}24`, border: `1px solid ${b.color}` }}
                >
                  {b.id}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="text-[13.5px] font-semibold text-text">{tr ? b.nameTr : b.name}</span>
                    {b.indoorMap ? (
                      <span className="rounded-md bg-green/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-green">
                        {t('map.indoorLive')}
                      </span>
                    ) : (
                      <span className="rounded-md bg-cardHi px-1.5 py-0.5 font-mono text-[10px] text-text2">
                        {t('map.directoryOnly')}
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block truncate text-[11.5px] text-text2">{tr ? b.descTr : b.desc}</span>
                </span>
                <Icon name="arrow-r" size={14} className="text-text3" />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
