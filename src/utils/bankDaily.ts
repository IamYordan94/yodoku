// The daily ORDERLE and FERMI puzzles.
import orderleCalendar from '../data/calendar/orderle.json';
import fermiCalendar from '../data/calendar/fermi.json';
import { dailyPicker } from './dailyPick';
import { ORDERLE_BANK, FERMI_BANK } from './puzzleGenerator';

export const orderleDaily = dailyPicker(orderleCalendar, ORDERLE_BANK, (p) => p.rule);
export const fermiDaily = dailyPicker(fermiCalendar, FERMI_BANK, (p) => p.prompt);
