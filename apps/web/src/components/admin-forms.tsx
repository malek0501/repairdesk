'use client';

import { AlertCircle, Check, Copy } from 'lucide-react';
import { useActionState, useState } from 'react';
import { createInviteAction, extendAction, paymentAction, revokeInviteAction, suspendAction, termsAction, type AdminState } from '@/app/actions/admin';
import { SubmitButton } from './submit-button';

const none: AdminState = {};

function Feedback({ s }: { s: AdminState }) {
  if (s.error) {
    return (
      <p role="alert" className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--danger)' }}>
        <AlertCircle aria-hidden className="size-4" /> {s.error}
      </p>
    );
  }
  if (s.ok) {
    return (
      <p role="status" className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--success)' }}>
        <Check aria-hidden className="size-4" /> Enregistré
      </p>
    );
  }
  return null;
}

interface Plan {
  code: string;
  name: string;
  months: number;
  price_millimes: number;
}

export function ShopActions({ shopId, suspended, plans, onTrial, graceDays, defaultGrace }: { shopId: string; suspended: boolean; plans: Plan[]; onTrial: boolean; graceDays: number | null; defaultGrace: number }) {
  const [ext, extAct] = useActionState(extendAction.bind(null, shopId), none);
  const [pay, payAct] = useActionState(paymentAction.bind(null, shopId), none);
  const [terms, termsAct] = useActionState(termsAction.bind(null, shopId), none);
  const [sus, susAct] = useActionState(suspendAction.bind(null, shopId, !suspended), none);
  const id = (n: string) => `${n}-${shopId}`;

  return (
    <div className="grid gap-6 pt-4 lg:grid-cols-2 xl:grid-cols-4">
      <form action={payAct} className="space-y-3">
        <h4 className="font-semibold">Enregistrer un paiement reçu</h4>
        <div>
          <label htmlFor={id('plan')} className="label">Formule</label>
          <select id={id('plan')} name="plan" className="input" defaultValue={plans[0]?.code}>
            {plans.map((p) => (
              <option key={p.code} value={p.code}>{p.name} ({(p.price_millimes / 1000).toFixed(3)} TND)</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={id('method')} className="label">Mode</label>
          <select id={id('method')} name="method" className="input" defaultValue="cash">
            <option value="cash">Espèces</option>
            <option value="transfer">Virement</option>
            <option value="wallet">Portefeuille mobile</option>
            <option value="card">Carte</option>
            <option value="other">Autre</option>
          </select>
        </div>
        <div>
          <label htmlFor={id('amount')} className="label">Montant en TND <span className="text-muted">(vide = prix de la formule)</span></label>
          <input id={id('amount')} name="amount" inputMode="decimal" dir="ltr" className="input" placeholder="49.000" />
        </div>
        <div>
          <label htmlFor={id('ref')} className="label">Référence</label>
          <input id={id('ref')} name="reference" maxLength={120} className="input" />
        </div>
        <Feedback s={pay} />
        <SubmitButton>Enregistrer et créer la facture</SubmitButton>
      </form>

      <form action={extAct} className="space-y-3">
        <h4 className="font-semibold">Prolonger</h4>
        <div>
          <label htmlFor={id('days')} className="label">Jours à ajouter</label>
          <input id={id('days')} name="days" type="number" min={1} max={366} defaultValue={14} dir="ltr" className="input" />
        </div>
        <div>
          <label htmlFor={id('note')} className="label">Motif</label>
          <input id={id('note')} name="note" maxLength={200} className="input" placeholder="Geste commercial, pilote…" />
        </div>
        <Feedback s={ext} />
        <SubmitButton className="btn-ghost">Prolonger</SubmitButton>
      </form>

      <form action={termsAct} className="space-y-3">
        <h4 className="font-semibold">Essai et lecture seule</h4>
        {onTrial && (
          <div>
            <label htmlFor={id('trial')} className="label">Fin de l’essai dans… jours <span className="text-muted">(à partir d’aujourd’hui, vide = inchangé)</span></label>
            <input id={id('trial')} name="trialDays" type="number" min={0} max={365} dir="ltr" className="input" placeholder="30" />
          </div>
        )}
        <div>
          <label htmlFor={id('grace')} className="label">Jours avant la lecture seule, après la fin <span className="text-muted">(0 = tout de suite, vide = {defaultGrace} par défaut)</span></label>
          <input id={id('grace')} name="graceDays" type="number" min={0} max={90} defaultValue={graceDays ?? ''} dir="ltr" className="input" placeholder={String(defaultGrace)} />
        </div>
        <div>
          <label htmlFor={id('tnote')} className="label">Motif</label>
          <input id={id('tnote')} name="note" maxLength={200} className="input" />
        </div>
        <Feedback s={terms} />
        <SubmitButton className="btn-ghost">Enregistrer</SubmitButton>
      </form>

      <form action={susAct} className="space-y-3">
        <h4 className="font-semibold">{suspended ? 'Réactiver' : 'Suspendre'}</h4>
        {!suspended && (
          <div>
            <label htmlFor={id('reason')} className="label">Motif</label>
            <input id={id('reason')} name="reason" maxLength={200} className="input" />
          </div>
        )}
        <p className="text-sm text-muted">
          {suspended ? 'Le compte redevient normal selon ses dates.' : 'Le compte passe en lecture seule immédiatement. Rien n’est supprimé.'}
        </p>
        <Feedback s={sus} />
        <SubmitButton className={suspended ? 'btn-primary' : 'btn-ghost'}>{suspended ? 'Réactiver' : 'Suspendre'}</SubmitButton>
      </form>
    </div>
  );
}

export function InviteForm() {
  const [state, action] = useActionState(createInviteAction, none);
  const [copied, setCopied] = useState(false);
  const link = state.link && typeof window !== 'undefined' ? `${window.location.origin}/fr${state.link}` : '';
  return (
    <form action={action} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="lg:col-span-1">
          <label htmlFor="inv-note" className="label">Pour qui ?</label>
          <input id="inv-note" name="note" maxLength={120} className="input" placeholder="Atelier Sami, Sfax" />
        </div>
        <div>
          <label htmlFor="inv-days" className="label">Invitation valable (jours)</label>
          <input id="inv-days" name="days" type="number" min={1} max={365} defaultValue={14} dir="ltr" className="input" />
        </div>
        <div>
          <label htmlFor="inv-trial" className="label">Durée de l’essai (jours) <span className="text-muted">vide = défaut</span></label>
          <input id="inv-trial" name="trialDays" type="number" min={1} max={365} dir="ltr" className="input" placeholder="30" />
        </div>
        <div>
          <label htmlFor="inv-grace" className="label">Jours avant la lecture seule <span className="text-muted">0 = tout de suite</span></label>
          <input id="inv-grace" name="graceDays" type="number" min={0} max={90} dir="ltr" className="input" placeholder="défaut" />
        </div>
      </div>
      {state.error && <Feedback s={state} />}
      {state.code && (
        <div role="status" className="rounded-2xl p-4" style={{ background: 'var(--primary-soft)' }}>
          <p className="text-sm font-semibold">
            Code (affiché une seule fois) : <span className="font-mono" dir="ltr">{state.code}</span>
          </p>
          <p className="mt-1 break-all text-sm" dir="ltr">{link}</p>
          <button type="button" className="btn btn-ghost mt-3 min-h-10 px-3 text-sm" onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true))}>
            <Copy aria-hidden className="size-4" /> {copied ? 'Copié' : 'Copier le lien'}
          </button>
        </div>
      )}
      <div className="max-w-xs"><SubmitButton>Créer une invitation</SubmitButton></div>
    </form>
  );
}

export function RevokeButton({ id }: { id: string }) {
  return (
    <form action={revokeInviteAction.bind(null, id)}>
      <button type="submit" className="text-sm font-semibold underline underline-offset-4" style={{ color: 'var(--danger)' }}>Révoquer</button>
    </form>
  );
}

export function AdminLoginForm({ action }: { action: (p: AdminState, f: FormData) => Promise<AdminState> }) {
  const [state, act] = useActionState(action, none);
  return (
    <form action={act} className="space-y-4">
      <div>
        <label htmlFor="a-email" className="label">Email</label>
        <input id="a-email" name="email" type="email" required autoComplete="username" dir="ltr" className="input" />
      </div>
      <div>
        <label htmlFor="a-pw" className="label">Mot de passe</label>
        <input id="a-pw" name="password" type="password" required autoComplete="current-password" dir="ltr" className="input" />
      </div>
      <div>
        <label htmlFor="a-code" className="label">Code à 6 chiffres (application d’authentification)</label>
        <input id="a-code" name="code" inputMode="numeric" pattern="[0-9 ]{6,7}" required autoComplete="one-time-code" dir="ltr" className="input" />
      </div>
      {state.error && <Feedback s={state} />}
      <SubmitButton>Se connecter</SubmitButton>
    </form>
  );
}
