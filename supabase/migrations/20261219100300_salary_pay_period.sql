-- salary_tracking had no pay period, so the UI guessed "per year". Every existing record was
-- entered as a monthly amount, so existing rows become 'monthly' via the column default.
-- Values: 'monthly' | 'hourly' | 'yearly' (text, validated with Zod in salary_tracking.validation.ts).

alter table public.salary_tracking
  add column if not exists pay_period text not null default 'monthly';
