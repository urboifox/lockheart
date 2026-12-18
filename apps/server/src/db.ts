import postgres from 'postgres';

export type Sql = postgres.Sql;

export function createDb(url: string): Sql {
  return postgres(url, {
    max: 10,
    onnotice: () => {},
    // Return timestamptz as JS Date and keep `date` columns as plain YYYY-MM-DD strings.
    types: {
      date: {
        to: 1082,
        from: [1082],
        serialize: (x: string) => x,
        parse: (x: string) => x,
      },
    },
  });
}
