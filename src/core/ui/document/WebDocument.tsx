import {ScrollViewStyleReset, useServerDocumentContext} from 'expo-router/html';
import type {ReactNode} from 'react';
import {Children, isValidElement} from 'react';
import {APP_NAME} from '@/core/config/app';
import {MAIN_ID} from '../components/ScreenScaffold';
import {themeColorFor, WEB_FONT_PRELOADS, webDocumentCss} from '../theme/webCss';
import {themeBootScript} from './bootScript';

export const DOCUMENT_LINKS: readonly {rel: string; href: string; sizes?: string}[] = [
  {rel: 'icon', href: '/favicon.ico', sizes: '16x16 32x32 48x48'},
  {rel: 'apple-touch-icon', href: '/icons/apple-touch-icon.png', sizes: '180x180'},
  {rel: 'manifest', href: '/manifest.json'},
];

export function skipTargetCss(): string {
  return `#${MAIN_ID}:focus,#${MAIN_ID}:focus-visible{outline:none}`;
}

export function hasDocumentTitle(nodes: ReactNode): boolean {
  return Children.toArray(nodes).some((node) => isValidElement(node) && node.type === 'title');
}

export function WebDocument({children}: {children: ReactNode}) {
  const {htmlAttributes, headNodes, bodyAttributes, bodyNodes} = useServerDocumentContext();
  return (
    <html lang="en" data-theme="dark" data-accent="default" {...htmlAttributes}>
      <head>
        <meta charSet="utf-8"/>
        <meta httpEquiv="X-UA-Compatible" content="IE=edge"/>
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover"/>
        <meta name="theme-color" content={themeColorFor('dark')}/>
        <script dangerouslySetInnerHTML={{__html: themeBootScript()}}/>
        {DOCUMENT_LINKS.map((link) => <link key={link.rel} rel={link.rel} href={link.href} sizes={link.sizes}/>)}
        {WEB_FONT_PRELOADS.map((font) => <link key={font.href} rel="preload" as="font" type={font.type} href={font.href} crossOrigin="anonymous"/>)}
        <ScrollViewStyleReset/>
        <style dangerouslySetInnerHTML={{__html: `${webDocumentCss()}\n${skipTargetCss()}`}}/>
        {headNodes}
        {hasDocumentTitle(headNodes) ? null : <title>{APP_NAME}</title>}
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
