// Today's date for the app tabs, kept right when the app stays open past midnight.
import { useEffect, useState } from 'react';
import { getTodayDateStr } from '../../utils/dailySeed';

export function useToday(): string {
  const [today, setToday] = useState(() => getTodayDateStr());
  useEffect(() => {
    const update = () => setToday(getTodayDateStr());
    const id = window.setInterval(update, 30_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return today;
}
