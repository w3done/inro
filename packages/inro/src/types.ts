export interface Action {
    name: string;
    description: string;
    run: (options?: {
        directory?: string;
        yes?: boolean;
        git?: boolean;
        install?: boolean;
        offline?: boolean;
        fast?: boolean;
        flat?: boolean;
        cache?: boolean;
        compress?: boolean;
        subsetFonts?: boolean;
        fontFallbacks?: boolean;
        headers?: boolean;
        markdown?: boolean;
        sitemap?: string;
        lighthouse?: boolean;
        budget?: boolean;
        sizeBudget?: boolean;
    }) => Promise<void>;
}
