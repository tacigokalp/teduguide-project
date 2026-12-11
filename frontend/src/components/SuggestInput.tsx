/**
 * Search field with suggestions while typing (like Google Maps): rooms by code or name, and people.
 * Keyboard: ↓ / ↑ to move, Enter to open, Esc to close. Choosing a suggestion opens its page.
 */
import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { suggestions, type Suggestion } from '../lib/places';
import { Icon } from './Icon';
import { typeIcon } from './ui';

export function SuggestInput({
  id,
  value,
  onChange,
  placeholder,
  className = '',
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  className?: string;
}) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const items = useMemo(() => (open ? suggestions(value) : []), [open, value]);
  const tr = i18n.language.startsWith('tr');

  const pick = (s: Suggestion) => {
    setOpen(false);
    navigate(s.kind === 'place' ? `/place/${s.loc.locationId}` : `/person/${s.person.personId}`);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!items.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (a + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (a <= 0 ? items.length - 1 : a - 1));
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      pick(items[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div className="relative min-w-0 flex-1">
      <input
        id={id}
        type="search"
        autoComplete="off"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-autocomplete="list"
        aria-controls={items.length ? listId : undefined}
        aria-activedescendant={active >= 0 && items.length ? `${listId}-${active}` : undefined}
        className={`min-h-touch w-full min-w-0 bg-transparent text-[14px] text-text outline-none placeholder:text-text3 ${className}`}
      />
      {items.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          aria-label={t('search.suggestions')}
          className="absolute left-[-14px] right-[-60px] top-[calc(100%+10px)] z-[1100] overflow-hidden rounded-[14px] border border-lineHi bg-card shadow-[0_18px_40px_rgba(0,0,0,0.5)]"
        >
          {items.map((s, i) => (
            <li
              key={s.kind === 'place' ? `l${s.loc.locationId}` : `p${s.person.personId}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(s)}
              className={`flex min-h-touch cursor-pointer items-center gap-3 px-3.5 py-2 ${i === active ? 'bg-cardHi' : 'hover:bg-cardHi'}`}
            >
              <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${s.kind === 'person' ? 'bg-purple/15 text-purple' : 'bg-cardHi text-text2'}`}>
                <Icon name={s.kind === 'person' ? 'user' : typeIcon(s.loc.type)} size={14} />
              </span>
              {s.kind === 'place' ? (
                <span className="min-w-0 flex-1">
                  <span className="font-mono text-[12.5px] font-semibold text-red">{s.loc.code}</span>
                  <span className="ml-2 truncate text-[13px] text-text">{tr ? s.loc.nameTr ?? s.loc.name : s.loc.name}</span>
                  <span className="block text-[10.5px] text-text3">{s.loc.floor === 0 ? t('floors.ground') : t('floors.n', { n: s.loc.floor })}</span>
                </span>
              ) : (
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold text-text">{`${s.person.title ?? ''} ${s.person.name}`.trim()}</span>
                  <span className="block font-mono text-[10.5px] text-text3">{s.person.room ?? ''}</span>
                </span>
              )}
              <Icon name="arrow-r" size={13} className="text-text3" />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
