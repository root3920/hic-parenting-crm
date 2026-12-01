-- Migration: RPC function get_value_ladder_escalation(p_from, p_to)
-- Computes Value Ladder escalation metrics for the dashboard.
-- Run manually in Supabase SQL Editor.

CREATE OR REPLACE FUNCTION get_value_ladder_escalation(p_from date, p_to date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result jsonb;
BEGIN
  WITH
  -- All low-ticket purchases (completed, cost 0-300, excluding certain offers)
  lt_all AS (
    SELECT
      lower(trim(buyer_email)) AS email,
      date,
      buyer_name,
      split_part(offer_title, ',', 1) AS product
    FROM transactions
    WHERE status = 'completed'
      AND cost > 0
      AND cost < 300
      AND lower(offer_title) NOT LIKE '%secure parent%'
      AND lower(offer_title) NOT LIKE '%raising%'
      AND lower(offer_title) NOT LIKE '%open house%'
      AND lower(offer_title) NOT LIKE '%referral%'
  ),
  -- First low-ticket purchase per email
  lt_first AS (
    SELECT DISTINCT ON (email)
      email, date AS first_lt_date, product, buyer_name
    FROM lt_all
    ORDER BY email, date ASC
  ),
  -- Cohort: first LT within the selected range
  lt_cohort AS (
    SELECT * FROM lt_first
    WHERE first_lt_date >= p_from AND first_lt_date <= p_to
  ),

  -- Trial starts from spc_members
  trial_members AS (
    SELECT
      lower(trim(email)) AS email,
      COALESCE(joined_at, created_at::date) AS trial_date,
      name
    FROM spc_members
    WHERE status = 'trial'
       OR converted_from_trial = true
       OR trial_end_date IS NOT NULL
       OR COALESCE(trial_days, 0) > 0
  ),
  -- Trial starts from spc_cancellations
  trial_cancels AS (
    SELECT
      lower(trim(email)) AS email,
      COALESCE(subscribed_at, cancelled_at::date) AS trial_date,
      name
    FROM spc_cancellations
    WHERE cancel_type = 'trial_cancel' OR trial_cancel = true
  ),
  -- Union and dedupe: one row per email with earliest trial date
  trials_all AS (
    SELECT DISTINCT ON (email)
      email, trial_date, name
    FROM (
      SELECT email, trial_date, name FROM trial_members
      UNION ALL
      SELECT email, trial_date, name FROM trial_cancels
    ) t
    WHERE email IS NOT NULL AND trial_date IS NOT NULL
    ORDER BY email, trial_date ASC
  ),

  -- High-ticket from transactions
  ht_tx AS (
    SELECT DISTINCT ON (lower(trim(buyer_email)))
      lower(trim(buyer_email)) AS email,
      date AS ht_date,
      offer_title AS ht_product,
      buyer_name AS ht_name
    FROM transactions
    WHERE status = 'completed'
      AND cost >= 500
      AND (
        lower(offer_title) LIKE '%parenting with understanding%'
        OR lower(offer_title) LIKE '%pwu%'
        OR lower(offer_title) LIKE '%advance mentorship%'
      )
    ORDER BY lower(trim(buyer_email)), date ASC
  ),
  -- High-ticket from escalated spc_members
  ht_esc AS (
    SELECT
      lower(trim(email)) AS email,
      escalated_at AS ht_date,
      COALESCE(escalated_program, 'Escalated (SPC)') AS ht_product,
      name AS ht_name
    FROM spc_members
    WHERE (status = 'escalated' OR escalated_at IS NOT NULL)
      AND escalated_at IS NOT NULL
  ),
  -- Union HT sources, dedupe keeping earliest date per email
  ht_all AS (
    SELECT DISTINCT ON (email)
      email, ht_date, ht_product, ht_name
    FROM (
      SELECT * FROM ht_tx
      UNION ALL
      SELECT * FROM ht_esc
    ) h
    WHERE email IS NOT NULL
    ORDER BY email, ht_date ASC
  ),

  -------------------------------------------------------------------
  -- METRIC 1: Low Ticket cohort → Trial SPC
  -------------------------------------------------------------------
  m1 AS (
    SELECT
      lt.email,
      lt.product,
      ta.trial_date,
      (ta.trial_date - lt.first_lt_date) AS days_to_trial
    FROM lt_cohort lt
    LEFT JOIN trials_all ta ON ta.email = lt.email AND ta.trial_date >= lt.first_lt_date
  ),
  m1_stats AS (
    SELECT
      COUNT(*)::int AS lt_buyers,
      COUNT(trial_date)::int AS lt_to_trial,
      ROUND(COUNT(trial_date)::numeric / NULLIF(COUNT(*), 0) * 100, 1) AS lt_to_trial_pct,
      ROUND(AVG(days_to_trial) FILTER (WHERE trial_date IS NOT NULL))::int AS avg_days
    FROM m1
  ),
  -- Breakdown by first product (only products with >= 20 buyers)
  m1_breakdown AS (
    SELECT
      product,
      COUNT(*)::int AS total,
      COUNT(trial_date)::int AS converted,
      ROUND(COUNT(trial_date)::numeric / NULLIF(COUNT(*), 0) * 100, 1) AS pct
    FROM m1
    GROUP BY product
    HAVING COUNT(*) >= 20
    ORDER BY COUNT(trial_date)::numeric / NULLIF(COUNT(*), 0) DESC
  ),

  -------------------------------------------------------------------
  -- METRIC 2: Trial SPC → High Ticket
  -------------------------------------------------------------------
  trials_in_range AS (
    SELECT * FROM trials_all
    WHERE trial_date >= p_from AND trial_date <= p_to
  ),
  m2 AS (
    SELECT
      tr.email,
      tr.trial_date,
      tr.name AS trial_name,
      h.ht_date,
      h.ht_product,
      h.ht_name
    FROM trials_in_range tr
    LEFT JOIN ht_all h ON h.email = tr.email AND h.ht_date >= tr.trial_date
  ),
  m2_stats AS (
    SELECT
      COUNT(*)::int AS trials,
      COUNT(ht_date)::int AS trials_to_ht,
      ROUND(COUNT(ht_date)::numeric / NULLIF(COUNT(*), 0) * 100, 1) AS trials_to_ht_pct
    FROM m2
  ),
  m2_list AS (
    SELECT
      COALESCE(ht_name, trial_name) AS name,
      email,
      trial_date::text AS trial_date,
      ht_date::text AS ht_date,
      ht_product
    FROM m2
    WHERE ht_date IS NOT NULL
    ORDER BY ht_date DESC
  )

  SELECT jsonb_build_object(
    'lt_buyers',            (SELECT lt_buyers FROM m1_stats),
    'lt_to_trial',          (SELECT lt_to_trial FROM m1_stats),
    'lt_to_trial_pct',      (SELECT lt_to_trial_pct FROM m1_stats),
    'avg_days_lt_to_trial', (SELECT avg_days FROM m1_stats),
    'breakdown_by_product', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'product', product, 'total', total, 'converted', converted, 'pct', pct
    )), '[]'::jsonb) FROM m1_breakdown),
    'trials',               (SELECT trials FROM m2_stats),
    'trials_to_ht',         (SELECT trials_to_ht FROM m2_stats),
    'trials_to_ht_pct',     (SELECT trials_to_ht_pct FROM m2_stats),
    'ht_list',              (SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'name', name, 'email', email, 'trial_date', trial_date,
      'ht_date', ht_date, 'ht_product', ht_product
    )), '[]'::jsonb) FROM m2_list)
  ) INTO result;

  RETURN result;
END;
$$;

GRANT EXECUTE ON FUNCTION get_value_ladder_escalation(date, date) TO authenticated;
