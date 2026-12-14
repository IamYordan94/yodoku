// The message strip that sits directly above the bottom deck.
import type { Feedback } from './useFeedback';

export default function FeedbackStrip({ feedback }: { feedback: Feedback | null }) {
  return (
    <div className="yk-feedback-slot" role="status" aria-live="polite">
      {feedback && (
        <div key={feedback.id} className={`yk-feedback yk-feedback--${feedback.kind}`}>
          {feedback.text}
        </div>
      )}
    </div>
  );
}
