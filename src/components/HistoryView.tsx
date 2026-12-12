import {ArrowLeft, Clock, Trash2, Volume2} from 'lucide-react';
import type {DetectionHistoryEntry} from '../types/vision';

interface HistoryViewProps {
  entries: DetectionHistoryEntry[];
  onRepeatAnnouncement: (text: string) => void;
  onClearHistory: () => void;
  onBack: () => void;
}

export function HistoryView({
  entries,
  onRepeatAnnouncement,
  onClearHistory,
  onBack,
}: HistoryViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1E335A] pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Monitor dashboard"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#243B6B] bg-[#0E1C36] px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#15284D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back</span>
          </button>
          <div>
            <h1 className="text-xl font-bold text-white sm:text-2xl">
              Detection History
            </h1>
            <p className="text-xs text-slate-300">
              Stored locally on device · No camera images saved ·{' '}
              <span className="font-mono tabular-nums">{entries.length}</span>{' '}
              {entries.length === 1 ? 'record' : 'records'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClearHistory}
          disabled={entries.length === 0}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-red-400/40 bg-red-950/40 px-4 py-2 text-sm font-semibold text-red-100 transition-colors hover:bg-red-900/50 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
        >
          <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Clear History</span>
        </button>
      </div>

      {entries.length === 0 ? (
        <div className="rounded-xl border border-[#1E335A] bg-[#0E1C36] p-8 text-center">
          <Clock className="mx-auto h-10 w-10 text-blue-300" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-white">
            No Detections Recorded Yet
          </h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-300">
            Real detections from live monitoring or manual captures will appear here with timestamps, confidence scores, and spoken announcements.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-[#1E335A] overflow-hidden rounded-xl border border-[#1E335A] bg-[#0E1C36]">
          {entries.map((entry) => {
            const timeFormatted = new Date(entry.timestamp).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            });
            const confidenceFormatted =
              entry.confidence !== null
                ? `${Math.round(entry.confidence * 100)}%`
                : 'N/A';

            return (
              <li
                key={entry.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base font-semibold text-white">
                    <span className="capitalize">{entry.objectLabel}</span>
                    {entry.isExperimental && (
                      <span className="text-xs font-medium text-amber-300">
                        · Experimental cloud detection
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-slate-200">
                    “{entry.spokenAnnouncement}”
                  </p>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-300 font-mono tabular-nums">
                    <span>{timeFormatted}</span>
                    <span aria-hidden="true">·</span>
                    <span>Confidence {confidenceFormatted}</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">Direction: {entry.direction}</span>
                    <span aria-hidden="true">·</span>
                    <span>{entry.distanceText}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onRepeatAnnouncement(entry.spokenAnnouncement)}
                  aria-label={`Repeat announcement: ${entry.spokenAnnouncement}`}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#243B6B] bg-[#081226] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#15284D] whitespace-nowrap shrink-0"
                >
                  <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Repeat Announcement</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
