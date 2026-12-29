import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Icon } from '@hotelos/ui';
import { useStaffAlertBell, useStaffAlertList } from '../lib/notifications.js';
import { useT } from '../i18n/index.jsx';
import { AlertKindPreferences } from './AlertKindPreferences.jsx';
import { AlertList } from './AlertList.jsx';

/**
 * Üst bardaki zil — personele düşen uyarılar (modül 9).
 *
 * - Rozet: son bakıştan sonra gelen uyarılar. Zil açılınca sıfırlanır.
 * - Liste: en yeni önce; okunmamış olan koyu. Tıklayınca okundu olur ve
 *   ilgili ekrana gider (konuşma, istek, bildirim geçmişi).
 * - Kişi istemediği türleri susturabilir (ör. resepsiyon şefi misafir
 *   mesajlarını gelen kutusundan zaten izliyor).
 *
 * Açılır panel bir diyalog gibi davranır: Esc kapatır ve odağı zile geri
 * verir; dışarı tıklamak kapatır.
 */
export function AlertBell() {
  const t = useT();
  const navigate = useNavigate();
  const bell = useStaffAlertBell();
  const [isOpen, setIsOpen] = useState(false);
  const [showPreferences, setShowPreferences] = useState(false);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const panelRef = useRef(null);
  const panelId = useId();
  const headingId = useId();

  const { summary, unseenCount, capped } = bell;
  const hasUnseen = unseenCount > 0;
  const staffKnown = summary?.staffKnown !== false;

  const list = useStaffAlertList(bell, { enabled: isOpen && staffKnown });

  useEffect(() => {
    if (!isOpen) return undefined;
    panelRef.current?.focus();

    const close = () => {
      setIsOpen(false);
      setShowPreferences(false);
    };
    const handlePointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) close();
    };
    const handleKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      close();
      buttonRef.current?.focus();
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  function openAlert(alert) {
    list.markRead(alert);
    setIsOpen(false);
    if (alert.link) navigate(alert.link);
  }

  const badgeText = capped ? '99+' : String(unseenCount);
  const buttonLabel = hasUnseen ? (capped ? t('layout.alertBell.buttonUnseenMany') : t('layout.alertBell.buttonUnseen', { count: unseenCount })) : t('layout.alertBell.title');
  const mutedKinds = summary?.mutedKinds ?? [];

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        aria-label={buttonLabel}
        title={t('layout.alertBell.title')}
        onClick={() => {
          setIsOpen((open) => !open);
          setShowPreferences(false);
        }}
        className="relative inline-flex size-[42px] shrink-0 items-center justify-center rounded-control border border-line bg-surface text-ink shadow-soft transition duration-200 hover:bg-line"
      >
        <Icon name="bell" className="size-[18px]" />
        {hasUnseen && (
          <span
            aria-hidden="true"
            className="absolute -right-1.5 -top-1.5 min-w-5 rounded-full bg-sec-strong px-1 text-center text-[0.68rem] font-bold leading-5 text-white ring-2 ring-canvas tabular-nums"
          >
            {badgeText}
          </span>
        )}
      </button>
      <span className="sr-only" aria-live="polite">
        {hasUnseen ? (capped ? t('layout.alertBell.unseenLiveMany') : t('layout.alertBell.unseenLive', { count: unseenCount })) : ''}
      </span>

      {isOpen && (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-labelledby={headingId}
          tabIndex={-1}
          className="fixed inset-x-4 top-[4.75rem] z-30 flex max-h-[min(34rem,calc(100dvh-6rem))] animate-pop-in flex-col rounded-panel border border-line bg-surface shadow-float outline-none sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[24rem]"
        >
          <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
            <h2 id={headingId} className="text-sm font-bold text-ink">
              {showPreferences ? t('layout.alertBell.preferencesTitle') : t('layout.alertBell.title')}
            </h2>
            <div className="flex items-center gap-1">
              {!showPreferences && list.items.some((item) => !item.read) && (
                <Button
                  variant="ghost"
                  size="sm"
                  icon="checkCheck"
                  disabled={list.isMarkingAll}
                  onClick={list.markAllRead}
                >
                  {t('layout.alertBell.markAllRead')}
                </Button>
              )}
              {staffKnown && (
                <button
                  type="button"
                  aria-pressed={showPreferences}
                  onClick={() => setShowPreferences((open) => !open)}
                  title={showPreferences ? t('layout.alertBell.backToAlerts') : t('layout.alertBell.preferences')}
                  aria-label={showPreferences ? t('layout.alertBell.backToAlerts') : t('layout.alertBell.preferences')}
                  className="grid size-8 place-items-center rounded-item text-ink-muted transition-colors hover:bg-black/[0.05] hover:text-ink"
                >
                  <Icon name={showPreferences ? 'arrowLeft' : 'sliders'} className="size-4" />
                </button>
              )}
            </div>
          </div>

          {!staffKnown && (
            <div className="p-4">
              <Alert tone="warning" title={t('layout.alertBell.noStaffTitle')}>
                {t('layout.alertBell.noStaffBody')}
              </Alert>
            </div>
          )}

          {staffKnown && showPreferences && (
            <AlertKindPreferences mutedKinds={mutedKinds} className="overflow-y-auto px-4 py-4" />
          )}

          {staffKnown && !showPreferences && (
            <AlertList
              query={list.query}
              items={list.items}
              onOpen={openAlert}
              mutedCount={mutedKinds.length}
            />
          )}
        </div>
      )}
    </div>
  );
}
