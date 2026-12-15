export interface Action {
    name: string;
    description: string;
    run: (options?: {
        offline?: boolean;
        fast?: boolean;
        flat?: boolean;
        cache?: boolean;
        compress?: boolean;
        subsetFonts?: boolean;
        fontFallbacks?: boolean;
        headers?: boolean;
        lighthouse?: boolean;
        budget?: boolean;
        sizeBudget?: boolean;
    }) => Promise<void>;
}
