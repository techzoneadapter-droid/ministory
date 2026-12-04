function d1Result(result) {
  return {results: result.rows, meta: {changes: result.rowsAffected}};
}

export function database(client) {
  return {
    prepare(sql) {
      const statement = args => ({
        query: {sql, args},
        first: async () => (await client.execute({sql, args})).rows[0] ?? null,
        all: async () => d1Result(await client.execute({sql, args})),
        run: async () => d1Result(await client.execute({sql, args})),
      });
      return {...statement([]), bind: (...args) => statement(args)};
    },
    async batch(statements) {
      return (await client.batch(statements.map(statement => statement.query), 'write')).map(d1Result);
    }
  };
}
