declare module 'subset-font' {
    interface AxisRange {
        min: number;
        max: number;
        default?: number;
    }

    interface SubsetFontOptions {
        targetFormat?: 'sfnt' | 'truetype' | 'woff' | 'woff2';
        preserveNameIds?: readonly number[];
        keepFeatures?: readonly string[];
        variationAxes?: Readonly<Record<string, number | AxisRange>>;
        noLayoutClosure?: boolean;
        glyphNames?: boolean;
        noHinting?: boolean;
        dropTables?: readonly string[];
        keepAllGlyphs?: boolean;
    }

    function subsetFont(originalFont: Buffer, text: string, options?: SubsetFontOptions): Promise<Buffer>;

    export = subsetFont;
}
