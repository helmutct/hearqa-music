'use client';

/**
 * A rede de segurança: um erro de render não pode matar o app.
 *
 * ⚠️ NÃO HAVIA NENHUM — zero `componentDidCatch` em todo o `src/`, e
 * `main.tsx` montava `<App />` directo. Um erro em qualquer componente
 * desmontava a árvore inteira e deixava um **ecrã branco**.
 *
 * ⚠️ E NO APK ISSO É UM BECO SEM SAÍDA. Não há barra de endereço para
 * recarregar, e nada em `src/` chama `location.reload()`. A única saída é
 * forçar o fecho do app — que a pessoa não sabe que precisa de fazer, porque
 * o ecrã não diz nada. O app parece morto.
 *
 * ⚠️ UMA CLASSE, E NÃO UM HOOK, porque o React não tem outra forma: não
 * existe equivalente de `componentDidCatch` em hooks. É a única classe deste
 * repositório, e é por isto.
 *
 * O QUE ISTO NÃO APANHA — e vale escrever, para ninguém confiar a mais:
 * erros dentro de handlers de eventos, em `setTimeout`, e em promessas
 * rejeitadas. O React só chama o boundary durante o render, o commit e os
 * efeitos. As falhas assíncronas continuam a precisar do seu próprio
 * tratamento, que é o que §2 deste trabalho foi arrumar.
 */

import { Component, type ErrorInfo, type ReactNode } from 'react';

import { diagError } from '../lib/diag';
import { t } from '../lib/i18n';

interface Props {
  children: ReactNode;
}

interface State {
  caiu: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { caiu: false };

  static getDerivedStateFromError(): State {
    return { caiu: true };
  }

  componentDidCatch(err: unknown, info: ErrorInfo): void {
    // ⚠️ `diag.ts` JÁ EXISTE E CHEGA AO `adb logcat` — é exactamente para isto
    // que foi escrito ("every failure on a real device arrived as one
    // sentence"). Sem esta linha, o único sinal de um ecrã branco no telemóvel
    // seria o fundador a dizer "parou de funcionar".
    diagError('render', 'boundary', err);
    // A pilha de componentes é o que diz ONDE, e não cabe no `diagError`.
    console.error(`HEARQA render:stack ${info.componentStack ?? ''}`);
  }

  render(): ReactNode {
    if (!this.state.caiu) return this.props.children;

    return (
      <div
        role="alert"
        className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-zinc-950 px-6 text-center"
      >
        <p className="text-sm text-zinc-300">{t('error.api.unknown')}</p>
        {/* ⚠️ RECARREGAR, E NÃO "limpar o estado e continuar". Um boundary que
            volta a montar a mesma árvore com o mesmo estado reentra no mesmo
            erro e pisca para sempre. Recarregar é a única recuperação honesta
            — e no APK é a ÚNICA, porque não há barra de endereço. */}
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="min-h-[44px] rounded-full bg-indigo-600 px-5 text-sm font-medium text-white hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
        >
          {t('error.restart')}
        </button>
      </div>
    );
  }
}
