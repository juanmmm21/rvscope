// Aparte de catalog.ts para que este pueda probarse con ficheros inventados.
export const exampleFiles: Record<string, string> = import.meta.glob<string>(
  '../../../examples/*.s',
  { query: '?raw', import: 'default', eager: true },
);
