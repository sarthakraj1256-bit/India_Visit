import { useState, type FormEvent } from 'react';
import { Plus, Send, X } from 'lucide-react';
import { SafeImage } from '@/src/components/ui/SafeImage';
import type { SupportTicketRecord } from '@/shared/types/api';
import type { CreateTicketPayload } from '@/src/components/portal/types';

interface SupportSectionProps {
  tickets: SupportTicketRecord[];
  currentUid: string;
  emailVerified: boolean;
  onCreateTicket: (payload: CreateTicketPayload) => Promise<SupportTicketRecord>;
  onReplyTicket: (ticketId: string, body: string) => Promise<void>;
}

const PORTAL_LANTERN_ILLUSTRATION = '/src/assets/images/portal_concierge_lantern_1798671855559.jpg';

export function SupportSection({
  tickets,
  currentUid,
  emailVerified,
  onCreateTicket,
  onReplyTicket,
}: SupportSectionProps) {
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(tickets[0]?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<CreateTicketPayload['category']>('planning');
  const [priority, setPriority] = useState<CreateTicketPayload['priority']>('normal');
  const [message, setMessage] = useState('');
  const [replyBody, setReplyBody] = useState('');

  const selected = tickets.find((t) => t.id === selectedId) ?? tickets[0] ?? null;

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!emailVerified) {
      setError('Verify your email address before opening a support ticket.');
      return;
    }
    setBusy(true);
    try {
      const created = await onCreateTicket({
        subject: subject.trim(),
        category,
        priority,
        message: message.trim(),
      });
      setSubject('');
      setMessage('');
      setCreateOpen(false);
      setSelectedId(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit support ticket.');
    } finally {
      setBusy(false);
    }
  };

  const handleReply = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected || !replyBody.trim()) return;
    setError(null);
    setBusy(true);
    try {
      await onReplyTicket(selected.id, replyBody.trim());
      setReplyBody('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reply.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-line">
        <div>
          <p className="text-xs font-medium text-terracotta tracking-wide">Private Concierge</p>
          <h1 className="mt-1 font-editorial text-3xl sm:text-4xl font-medium text-burgundy">
            Support Tickets
          </h1>
          <p className="mt-2 text-sm text-ink-muted max-w-[60ch]">
            Reach the India Visit support team for planning questions, safety orientation,
            or account assistance. Only your own tickets are visible here.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCreateOpen((v) => !v)}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {createOpen ? (
            <>
              <X className="w-4 h-4" aria-hidden="true" />
              Close Form
            </>
          ) : (
            <>
              <Plus className="w-4 h-4" aria-hidden="true" />
              New Ticket
            </>
          )}
        </button>
      </div>

      {error && (
        <div role="alert" className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-900">
          {error}
        </div>
      )}

      {createOpen && (
        <form
          onSubmit={handleCreate}
          className="rounded-2xl bg-cream-light border border-line p-6 space-y-4"
        >
          <h2 className="font-editorial text-2xl font-medium text-burgundy">
            Open a Support Ticket
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="tk-subject">
                Subject *
              </label>
              <input
                id="tk-subject"
                type="text"
                required
                minLength={4}
                maxLength={140}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Question about acclimatization days in Ladakh"
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="tk-cat">
                Category
              </label>
              <select
                id="tk-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as CreateTicketPayload['category'])}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
              >
                <option value="planning">Trip Planning</option>
                <option value="booking">Booking Request</option>
                <option value="safety">Safety & Orientation</option>
                <option value="account">Account & Privacy</option>
                <option value="technical">Technical</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="tk-pri">
                Priority
              </label>
              <select
                id="tk-pri"
                value={priority}
                onChange={(e) => setPriority(e.target.value as CreateTicketPayload['priority'])}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
              >
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="tk-msg">
                Message *
              </label>
              <textarea
                id="tk-msg"
                rows={4}
                required
                minLength={5}
                maxLength={2000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Describe how our team can help you."
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={busy || !emailVerified}
            className="min-h-[44px] px-5 py-2.5 rounded-lg bg-burgundy text-cream text-sm font-medium hover:bg-burgundy-deep disabled:opacity-50 cursor-pointer"
          >
            {busy ? 'Submitting…' : 'Submit Ticket'}
          </button>
        </form>
      )}

      {tickets.length === 0 ? (
        <div className="rounded-2xl bg-cream-light border border-line p-8 sm:p-10 flex flex-col sm:flex-row items-center gap-8">
          <div className="w-36 h-36 rounded-2xl overflow-hidden bg-cream shrink-0 border border-line/70">
            <SafeImage
              src={PORTAL_LANTERN_ILLUSTRATION}
              alt="Subtle 3D illustration of a pierced brass courtyard lantern on a terracotta base"
              fallbackTitle="Support"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="text-center sm:text-left">
            <h2 className="font-editorial text-2xl font-medium text-burgundy">
              No support tickets open
            </h2>
            <p className="mt-2 text-sm text-ink-muted leading-relaxed max-w-[50ch]">
              Need advice on regional seasons, dietary planning, or private account access?
              Open a ticket and our support team will respond securely inside this thread.
            </p>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="mt-5 min-h-[44px] px-5 py-2.5 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep cursor-pointer"
            >
              Open First Ticket
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 rounded-2xl bg-cream-light border border-line divide-y divide-line overflow-hidden">
            {tickets.map((t) => {
              const active = selected?.id === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedId(t.id)}
                  className={`w-full text-left p-5 transition-colors cursor-pointer space-y-1 ${
                    active ? 'bg-cream-warm' : 'hover:bg-cream-warm/50'
                  }`}
                >
                  <div className="text-xs text-ink-muted capitalize">
                    <span className="font-semibold text-burgundy">
                      {t.status.replace('_', ' ')}
                    </span>
                    {' · '}
                    {t.category}
                    {' · '}
                    {t.priority}
                  </div>
                  <p className="font-medium text-sm text-ink truncate">{t.subject}</p>
                  <p className="text-xs text-ink-muted tabular-nums">
                    {t.messages.length} {t.messages.length === 1 ? 'message' : 'messages'}
                  </p>
                </button>
              );
            })}
          </div>

          <section className="lg:col-span-7 rounded-2xl bg-cream-light border border-line p-6 space-y-5">
            {selected && (
              <>
                <div className="pb-4 border-b border-line">
                  <p className="text-xs text-terracotta font-medium capitalize">
                    {selected.status.replace('_', ' ')} · {selected.category} · {selected.priority}{' '}
                    priority
                  </p>
                  <h2 className="mt-1 font-editorial text-2xl font-medium text-burgundy">
                    {selected.subject}
                  </h2>
                </div>

                <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
                  {selected.messages.map((msg, i) => {
                    const isMine = msg.senderUid === currentUid;
                    return (
                      <div
                        key={msg.id || i}
                        className={`p-4 rounded-xl text-sm border ${
                          isMine
                            ? 'bg-cream-warm border-line text-ink'
                            : 'bg-white border-gold/40 text-ink'
                        }`}
                      >
                        <div className="text-xs text-ink-muted mb-1 tabular-nums">
                          {isMine ? 'You' : 'India Visit Support'}
                          {msg.createdAt ? ` · ${msg.createdAt.slice(0, 10)}` : ''}
                        </div>
                        <p className="leading-relaxed whitespace-pre-wrap">{msg.body}</p>
                      </div>
                    );
                  })}
                </div>

                {selected.status !== 'resolved' && selected.status !== 'closed' ? (
                  <form onSubmit={handleReply} className="pt-4 border-t border-line flex flex-col gap-3">
                    <textarea
                      rows={3}
                      required
                      maxLength={2000}
                      value={replyBody}
                      onChange={(e) => setReplyBody(e.target.value)}
                      placeholder="Write a reply…"
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
                    />
                    <button
                      type="submit"
                      disabled={busy || !emailVerified}
                      className="self-start min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep disabled:opacity-50 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" aria-hidden="true" />
                      {busy ? 'Sending…' : 'Send Reply'}
                    </button>
                  </form>
                ) : (
                  <p className="text-xs text-ink-muted pt-3 border-t border-line">
                    This ticket is {selected.status}. Open a new ticket if you need further help.
                  </p>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
