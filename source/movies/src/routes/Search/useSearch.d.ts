declare const useSearch: (searchParams: URLSearchParams, paused?: boolean) => [Search, (range: { start: number, end: number }) => void];
export = useSearch;
