import TestRenderer from 'react-test-renderer';
import type {ElementType, ReactElement} from 'react';
import type {ReactTestRenderer, TestRendererOptions} from 'react-test-renderer';

declare global {
    var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
    var IS_REACT_NATIVE_TEST_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.IS_REACT_NATIVE_TEST_ENVIRONMENT = true;

export const {act} = TestRenderer;

export interface TestInstance {
    instance: any;
    type: ElementType | string;
    props: {[propName: string]: any};
    parent: null | TestInstance;
    children: (TestInstance | string)[];
    find(predicate: (node: TestInstance) => boolean): TestInstance;
    findByType(type: ElementType | string): TestInstance;
    findByProps(props: {[propName: string]: any}): TestInstance;
    findAll(predicate: (node: TestInstance) => boolean, options?: {deep: boolean}): TestInstance[];
    findAllByType(type: ElementType, options?: {deep: boolean}): TestInstance[];
    findAllByProps(props: {[propName: string]: any}, options?: {deep: boolean}): TestInstance[];
}

export interface RenderOptions {
    createNodeMock?: TestRendererOptions['createNodeMock'];
}

export interface RenderResult {
    root: TestInstance;
    update: (next: ReactElement) => void;
    unmount: () => void;
    byRole: (role: string) => TestInstance[];
    byLabel: (label: string) => TestInstance[];
}

function hostNodes(root: TestInstance, predicate: (props: TestInstance['props']) => boolean): TestInstance[] {
    return root.findAll((node) => typeof node.type === 'string' && predicate(node.props));
}

export function render(element: ReactElement, options: RenderOptions = {}): RenderResult {
    let renderer: ReactTestRenderer | undefined;
    act(() => {
        renderer = TestRenderer.create(element, options.createNodeMock ? {createNodeMock: options.createNodeMock} : undefined);
    });
    const created = renderer as ReactTestRenderer;
    const root: TestInstance = created.root;
    return {
        root,
        update(next) {
            act(() => created.update(next));
        },
        unmount() {
            act(() => created.unmount());
        },
        byRole: (role) => hostNodes(root, (props) => props.role === role || props.accessibilityRole === role),
        byLabel: (label) => hostNodes(root, (props) => props['aria-label'] === label || props.accessibilityLabel === label),
    };
}
