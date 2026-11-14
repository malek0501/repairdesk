'use client';

import { Star } from 'lucide-react';
import { useActionState, useState } from 'react';
import { submitReviewAction, type ShopState } from '@/app/actions/shop';
import { fill, type Dict, type Locale } from '@/lib/i18n';
import { SubmitButton } from './submit-button';

/** The customer rates their finished repair (tracking page). Shown on the shop page only once the shop approves it. */
export function ReviewForm({ token, locale, t }: { token: string; locale: Locale; t: Dict }) {
  const [rating, setRating] = useState(0);
  const [state, action] = useActionState(submitReviewAction.bind(null, locale, token), {} as ShopState);
  if (state.ok) return <p role="status" className="glass mt-5 p-5 text-center text-sm font-semibold">{t.track.reviewThanks}</p>;
  return (
    <form action={action} className="glass mt-5 space-y-4 p-5">
      <h2 className="font-display text-center text-lg font-semibold">{t.track.reviewTitle}</h2>
      <fieldset className="flex justify-center gap-1" dir="ltr">
        <legend className="sr-only">{t.track.reviewTitle}</legend>
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className="cursor-pointer">
            <input type="radio" name="rating" value={n} required checked={rating === n} onChange={() => setRating(n)} className="peer sr-only" />
            <span className="grid size-12 place-items-center rounded-xl peer-focus-visible:outline-3 peer-focus-visible:outline-[var(--ring)]" title={fill(t.track.star, { n })}>
              <Star aria-hidden className="size-8" style={{ color: '#f59e0b', fill: n <= rating ? '#f59e0b' : 'transparent' }} />
              <span className="sr-only">{fill(t.track.star, { n })}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div>
        <label htmlFor="review-comment" className="label">{t.track.reviewComment}</label>
        <textarea id="review-comment" name="comment" rows={3} maxLength={500} className="input" />
      </div>
      {state.error && <p role="alert" className="text-sm font-medium" style={{ color: 'var(--danger)' }}>{state.error}</p>}
      <SubmitButton>{t.track.reviewSend}</SubmitButton>
    </form>
  );
}
