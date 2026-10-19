export async function up(knex) {
  const roles = await knex('pg_roles').whereIn('rolname', ['anon', 'authenticated']).pluck('rolname');
  for (const table of ['auth_sessions', 'refresh_tokens', 'cart_items', 'idempotency_keys']) {
    await knex.raw('ALTER TABLE public.?? ENABLE ROW LEVEL SECURITY', [table]);
    await knex.raw('REVOKE ALL ON TABLE public.?? FROM PUBLIC', [table]);
    for (const role of roles) await knex.raw('REVOKE ALL ON TABLE public.?? FROM ??', [table, role]);
  }
  const { rows } = await knex.raw("SELECT pg_get_serial_sequence('public.idempotency_keys', 'id') AS sequence");
  if (rows[0].sequence) {
    await knex.raw('REVOKE ALL ON SEQUENCE ?? FROM PUBLIC', [rows[0].sequence]);
    for (const role of roles) await knex.raw('REVOKE ALL ON SEQUENCE ?? FROM ??', [rows[0].sequence, role]);
  }
}

export async function down() {
  // Rolling back application code must not reopen private API data to browser roles.
}
