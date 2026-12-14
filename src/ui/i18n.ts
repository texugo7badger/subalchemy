/**
 * i18n dictionary for the SubAlchemy UI — single source of copy truth.
 *
 * Locales: pt-BR (default) and en. Copy is hand-written in both languages —
 * no machine-translation feel. Brand/product names (SubAlchemy, Stremio, SRT,
 * VTT, ASS, SSA, Tizen, Kitsu) stay unchanged in every locale.
 *
 * Parity is enforced three ways:
 *  - `CopyKey` is derived from the pt-BR dictionary, so `en` must redeclare
 *    every key (missing key = compile error, never a silent fallback);
 *  - `assertKeyParity()` re-checks at runtime for tests/evidence;
 *  - `t()` throws on an unknown key instead of rendering it raw.
 */

import { LANGUAGE_NAMES } from '../config/constants';
import { LANGUAGES_UI } from './tokens';

export const LOCALES = ['pt-BR', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'pt-BR';

/** Cookie that persists the explicit UI choice (1 year, SameSite=Lax). */
export const LANG_COOKIE = 'sa_lang';

export function isLocale(value: unknown): value is Locale {
  return value === 'pt-BR' || value === 'en';
}

/** Canonical URL path for a locale (pt-BR is un-prefixed). */
export function pathForLocale(locale: Locale, base: '/' | '/configure'): string {
  return locale === DEFAULT_LOCALE ? base : base === '/' ? '/en' : '/en/configure';
}

const ptBR = {
  // Shared chrome
  'skip.toContent': 'Pular para o conteúdo',
  'nav.main': 'Principal',
  'nav.releases': 'Releases',
  'nav.configure': 'Configurar addon',
  'nav.backHome': '← Voltar ao início',
  'lang.switcherAria': 'Idioma da interface',
  'badge.aria': 'Símbolo do SubAlchemy',
  'footer.madeBy': 'feito por',

  // Meta
  'meta.landing.title': 'SubAlchemy — Suas legendas, completas em qualquer tela.',
  'meta.landing.desc':
    'Addon de legendas para Stremio: 5 fontes, 23 idiomas, conversão para SRT em tempo real e compatível com Tizen e Android TV.',
  'meta.landing.ogDesc':
    'Addon de legendas para Stremio: 5 fontes, conversão para SRT em tempo real, seguro para Tizen e Android TV.',
  'meta.configure.title': 'Configurar — SubAlchemy',
  'meta.configure.desc': 'Escolha os idiomas, adicione chaves de API opcionais e instale o addon no Stremio.',

  // Landing — hero
  'hero.eyebrow': 'Addon para Stremio · v{v}',
  'hero.titlePre': 'Sua central de ',
  'hero.titleAccent': 'legendas',
  'hero.titlePost': ' para o Stremio',
  'hero.lead':
    'Cinco fontes, 23 idiomas e conversão para SRT em tempo real. A TV da sala entende tudo — sem formato estranho, sem legenda do episódio errado.',
  'hero.ctaDownload': 'Baixar para o meu PC',
  'hero.ctaGithub': 'Ver no GitHub',
  'hero.note1': 'Roda no seu PC ou VPS, sem serviço em segundo plano',
  'hero.note2': 'Cabeçalhos seguros para Tizen e Android TV',
  'hero.note3': 'Rejeição dura de episódio errado',
  'hero.sceneAria': 'Legendas VTT, ASS, SSA, ZIP e XZ entram no caldeirão e saem como SRT limpo',

  // Landing — problem
  'problem.h2': 'O problema',
  'problem.lead': 'Baixar a legenda é fácil. Fazer a TV da sala abrir essa legenda é que é difícil.',
  'problem.1.t': 'Tizen e Android TV só aceitam SRT',
  'problem.1.d':
    'Formatos modernos como VTT, ASS e SSA chegam travados no player da TV. O SubAlchemy converte tudo para SRT limpo antes de servir.',
  'problem.2.t': 'Legendas compactadas e com encoding torto',
  'problem.2.d':
    'ZIP, XZ e GZ são abertos na hora; ISO-8859-1, CP1251 e afins são detectados e convertidos para UTF-8.',
  'problem.3.t': 'Episódio errado na hora de assistir',
  'problem.3.d':
    'A pontuação de correspondência domina a temporada e o episódio, penaliza SDH e rejeita de vez candidatos fora da janela de tempo.',

  // Landing — how it works
  'how.h2': 'Como funciona',
  'how.1.t': 'Instale no seu PC',
  'how.1.d':
    'Um binário único para Windows, Linux ou macOS. Roda em primeiro plano e serve a rede local — nada de bandeja ou daemon.',
  'how.2.t': 'Configure os idiomas',
  'how.2.d':
    'Na página /configure, escolha até 3 idiomas por prioridade e, se quiser, adicione chaves de API das fontes.',
  'how.3.t': 'Instale no Stremio',
  'how.3.d':
    'Escaneie o QR code ou toque em “Instalar no Stremio”. O addon já entra configurado na sua conta.',

  // Landing — providers
  'fonts.h2': 'Cinco fontes, uma resposta por idioma',
  'fonts.leadPre': 'Cada busca consulta todas as fontes em paralelo e devolve o melhor resultado ',
  'fonts.leadAccent': 'por idioma pedido',
  'fonts.leadPost': ' — até 3 idiomas por vez.',
  'prov.opensubtitles.d': 'A maior base aberta; opcional com chave da API.',
  'prov.animetosho.d': 'Fan legends para anime, sem chave.',
  'prov.subdl.d': 'Grande acervo multilíngue; chave opcional.',
  'prov.subsource.d': 'Comunidade ativa; chave opcional.',
  'prov.wyzie.d': 'Busca rápida e leve; chave opcional.',

  // Landing — languages cloud
  'langs.h2': '23 idiomas, com as variações que importam',
  'langs.lead':
    'Português do Brasil, português de Portugal e português neutro são tratados como alvos distintos — nunca colapsados num só código.',

  // Landing — install
  'inst.h2': 'Instalação em 3 abas',
  'inst.lead': 'Baixe o binário da versão {v} e execute na pasta que preferir. Não há instalador: é um arquivo só.',
  'inst.tablistAria': 'Sistemas operacionais',
  'inst.win.p1': 'Abra o PowerShell e baixe o executável e os checksums:',
  'inst.verify': 'Confira o SHA-256 antes de executar:',
  'inst.win.p2':
    'Depois execute <code>subalchemy-windows-x64.exe</code> — o servidor sobe em <code>http://localhost:7777</code>.',
  'inst.linux.p1': 'Para Raspberry Pi ou arm64, troque <code>subalchemy-linux-x64</code> por <code>subalchemy-linux-arm64</code>.',
  'inst.macos.p1': 'Em Macs Intel, use <code>subalchemy-darwin-x64</code>.',

  // Landing — VPS
  'vps.h2': 'Ou deixe num VPS',
  'vps.lead': 'Para nunca depender do PC ligado, construa a imagem Docker direto do repositório:',
  'vps.note': 'A imagem é construída localmente do código-fonte (sem tag móvel :latest). O manifesto usa o domínio do VPS em vez do IP da rede local.',

  // Landing — final CTA
  'cta2.h2': 'Pronto para transformar suas legendas?',
  'cta2.lead': 'Configure os idiomas, escaneie o QR e assista.',
  'cta2.btnConfigure': 'Configurar agora',
  'cta2.btnSource': 'Código-fonte',

  // Landing — FAQ
  'faq.h2': 'Perguntas frequentes',
  'faq.1.q': 'Preciso de chave de API?',
  'faq.1.a':
    'Não para começar: AnimeTosho, SubDL, SubSource e Wyzie funcionam sem chave (com limites). A chave do OpenSubtitles é opcional e amplia o acervo.',
  'faq.2.q': 'Funciona na TV Samsung (Tizen)?',
  'faq.2.a':
    'Sim. O servidor entrega o SRT com cabeçalhos e nomes de arquivo que os players de Tizen e Android TV aceitam, evitando “legenda não suportada”.',
  'faq.3.q': 'Os dados passam por terceiros?',
  'faq.3.a':
    'As buscas vão direto do seu servidor para as fontes de legendas. Chaves de API ficam no seu disco, criptografadas na URL de instalação, e nunca aparecem em logs.',
  'faq.4.q': 'Precisa de internet o tempo todo?',
  'faq.4.a':
    'Sim, para buscar legendas novas. As respostas ficam em cache por 12 horas, então replays imediatos não repetem a busca.',
  'faq.5.q': 'Roda em qual sistema?',
  'faq.5.a': 'Windows (x64), Linux (x64 e arm64) e macOS (x64 e arm64). Para VPS, há imagem Docker pronta.',

  // Configure
  'cfg.h1': 'Configurar o SubAlchemy',
  'cfg.lead': 'Três passos e o addon entra no Stremio já configurado. Tudo fica no seu servidor.',
  'cfg.langs.h2': '1 · Idiomas por prioridade',
  'cfg.langs.lead':
    'Escolha até 3. O primeiro tem prioridade; os demais entram como reserva. A resposta traz o melhor resultado <em>por idioma</em>.',
  'cfg.langs.filterLabel': 'Filtrar idiomas',
  'cfg.langs.filterPlaceholder': 'Filtrar idiomas…',
  'cfg.langs.groupAria': 'Idiomas disponíveis',
  'cfg.langs.optional': 'opcional',
  'cfg.keys.h2': '2 · Chaves de API',
  'cfg.keys.h2Note': '(todas opcionais)',
  'cfg.keys.keyLabel': 'Chave de API do {p}',
  'cfg.keys.placeholder': 'Chave de API',
  'cfg.keys.test': 'Testar',
  'key.subdl.hint': 'Opcional. Pegue em subdl.com → API. Sem chave a fonte responde com limites.',
  'key.subsource.hint': 'Opcional. Conta gratuita em subsource.net.',
  'key.wyzie.hint': 'Opcional. Chave no painel do Wyzie.',
  'key.opensubtitles.hint':
    'Opcional, mas recomendado: maior acervo em português. Crie em opensubtitles.com → API keys.',
  'cfg.adv.h2': '3 · Avançado',
  'cfg.adv.label': 'Permitir correspondência legada',
  'cfg.adv.note':
    'Aceita candidatos fora dos critérios rígidos de episódio/tempo quando nada melhor é encontrado. Por padrão está desligado: um episódio errado é rejeitado de vez.',
  'cfg.sys.h2': 'Sistema',
  'cfg.sys.lead': 'Tudo o que o addon ocupa no seu PC, medido em tempo real.',
  'cfg.sys.ramUnit': 'MB de RAM',
  'cfg.sys.uptime': 'Ativo há',
  'cfg.sys.process': 'Processo',
  'cfg.sys.port': 'Porta',
  'cfg.sys.mode': 'Modo',
  'cfg.sys.version': 'Versão',
  'cfg.sys.autostartLabel': 'Iniciar junto com o PC',
  'cfg.sys.autostartNote':
    'Desligado por padrão: nada sobe sozinho sem a sua escolha. Ao ativar, o SubAlchemy inicia quando o PC liga.',
  'cfg.exec.h2': 'Execução',
  'cfg.exec.lead':
    'Com o ícone na bandeja você pode fechar o terminal; o servidor continua para a TV.',
  'cfg.exec.autostartCmdNote': 'Ao ativar, o atalho criado executa:',
  'cfg.exec.cmdStart': 'subalchemy --background --tray',
  'cfg.exec.btnLogs': 'Abrir pasta de logs',
  'cfg.exec.btnStop': 'Parar servidor',
  'cfg.exec.btnCopyStart': 'Copiar comando de start',
  'cfg.tv.h2': 'Conexão da TV',
  'cfg.tv.lead': 'A TV está falando com este servidor? Veja o último pedido, o endereço da rede e teste uma legenda de verdade.',
  'cfg.tv.last': 'Último pedido da TV:',
  'cfg.tv.none': 'Nenhum pedido da TV ainda — instale nesta TV usando o endereço LAN abaixo.',
  'cfg.tv.lanLabel': 'URL do manifesto na rede',
  'cfg.tv.copyAria': 'Copiar URL do manifesto para a TV',
  'cfg.tv.testH3': 'Testar legenda',
  'cfg.tv.testLead': 'Consulta de verdade nas fontes, sem abrir o Stremio.',
  'cfg.tv.btnMovie': 'Filme · The Matrix',
  'cfg.tv.btnAnime': 'Anime · Naruto Shippuden',
  'cfg.tv.fixesH3': 'Se a TV não chegar',
  'cfg.tv.fix1': 'Na TV, use o endereço da rede — nunca localhost:',
  'cfg.tv.fix2': 'Libere a porta TCP {port} no firewall do PC:',
  'cfg.tv.fixWin': 'Windows (PowerShell como administrador):',
  'cfg.tv.fixLinux': 'Linux (ufw):',
  'cfg.install.h2': 'Instalar no Stremio',
  'cfg.install.step1': 'Salve a configuração — o link do manifesto é gerado com criptografia.',
  'cfg.install.step2': 'Cole a URL no Stremio (Addons → Adicionar addon) ou escaneie o QR na aba TV.',
  'cfg.install.step3': 'Ative o addon no catálogo e assista.',
  'cfg.install.urlLabel': 'URL do manifesto',
  'cfg.install.urlPlaceholder': 'Configure e salve para gerar',
  'cfg.install.modeAria': 'Onde o Stremio está instalado',
  'cfg.install.tabDesktop': 'Este PC / Desktop',
  'cfg.install.tabTv': 'TV / mesma Wi-Fi',
  'cfg.install.desktopLabel': 'Stremio neste PC',
  'cfg.install.desktopHow': 'No Stremio: Addons → Adicionar addon → cole esta URL.',
  'cfg.install.tvLabel': 'Stremio na TV',
  'cfg.install.lanUrlLabel': 'URL do manifesto na rede',
  'cfg.install.copyAria': 'Copiar URL do manifesto',
  'cfg.install.copyLanAria': 'Copiar URL da rede',
  'cfg.install.tvNote':
    'O PC precisa ficar ligado, na mesma Wi-Fi, com a porta TCP {port} liberada no firewall.',
  'cfg.install.localhostWarn':
    'Na TV, localhost é a própria TV — use o endereço da rede abaixo.',
  'cfg.install.localOnly':
    'Rede local desativada (--local-only). Para liberar a TV, inicie o servidor com --host 0.0.0.0.',
  'cfg.install.qrAria': 'QR code do manifesto para instalar no Stremio',
  'cfg.install.qrNote':
    'Aponte a câmera do celular. O QR usa sempre o endereço da rede — nunca localhost.',
  'cfg.install.save': 'Salvar e gerar link',
  'cfg.install.copyPrimary': 'Copiar URL do Stremio',
  'cfg.install.install': 'Instalar no Stremio',
  'cfg.install.note':
    'A URL de instalação carrega sua configuração criptografada — ninguém além do seu servidor consegue ler as chaves.',
  'cfg.install.noteHttp':
    'Este servidor é HTTP local: o Stremio Desktop aceita a URL colada. O botão de instalação só existe em servidores HTTPS públicos.',

  // Configure — Updates card
  'cfg.upd.h2': 'Atualizações',
  'cfg.upd.lead': 'O SubAlchemy olha o GitHub Releases e traz a nova versão para o seu PC.',
  'cfg.upd.current': 'Versão atual',
  'cfg.upd.latest': 'Última versão',
  'cfg.upd.checkBtn': 'Verificar agora',
  'cfg.upd.installBtn': 'Baixar e instalar',
  'cfg.upd.notes': 'Notas da versão',
  'cfg.upd.notesNone': 'Notas indisponíveis',
  'cfg.upd.lastCheck': 'Última verificação',
  'cfg.upd.autoCheckLabel': 'Verificar diariamente',
  'cfg.upd.autoCheckNote':
    'Uma checagem silenciosa por dia; nova versão entra como aviso, nunca como instação. Controle: UPDATE_AUTOCHECK=0.',
  'cfg.upd.autoInstallLabel': 'Instalar automaticamente',
  'cfg.upd.autoInstallNote':
    'Desligado por padrão: a versão nova só entra com o seu clique. Ao ligar (UPDATE_AUTOINSTALL=1), o SubAlchemy instala sozinho sem perguntar.',
  'cfg.upd.serverNote': 'Em modo servidor, a atualização é do compose: rode docker compose pull e recrie o contêiner.',
  'cfg.upd.checkAria': 'Verificar se há atualização agora',
  'cfg.upd.installAria': 'Baixar e instalar a atualização',
  'cfg.upd.autoCheckAria': 'Alternar verificação diária de atualizações',
  'cfg.upd.autoInstallAria': 'Alternar instalação automática de atualizações',

  // Client-side strings (injected as JSON for app.js)
  'client.copied': 'Copiado',
  'client.copyCommand': 'Copiar comando',
  'client.chipsStatus': '{n} de {max} idiomas escolhidos.',
  'client.chipsOrder': ' Ordem: ',
  'client.keyEmpty': 'Digite uma chave primeiro.',
  'client.keyTesting': 'Testando…',
  'client.keyOk': 'Chave válida.',
  'client.keyRefused': 'Chave recusada pelo provedor.',
  'client.keyProviderError': 'Não foi possível contactar o provedor.',
  'client.keyNetwork': 'Não foi possível falar com o servidor.',
  'client.saveEmpty': 'Escolha pelo menos um idioma',
  'client.saveError': 'Erro ao gerar o link — o servidor respondeu mal.',
  'client.copyStatus': 'URL copiada — cole no Stremio (Addons → Adicionar addon).',
  'client.sysSaving': 'Salvando…',
  'client.sysAutostartOn': 'Autostart ativado — o SubAlchemy sobe junto com o PC.',
  'client.sysAutostartOff': 'Autostart desativado — ele só sobe quando você abrir.',
  'client.sysAutostartError': 'Não foi possível salvar o autostart.',
  'client.sysStatusFail': 'Status do sistema indisponível.',
  'client.sysReasonDevMode':
    'Indisponível no modo dev: execute o binário instalado para gerenciar o autostart.',
  'client.sysReasonUnknown': 'Autostart não suportado neste sistema.',
  'client.sysReasonWriteFailed': 'Não foi possível gravar o autostart — verifique sua pasta de usuário.',
  'client.tvLast': 'Último pedido da TV:',
  'client.tvNone': 'Nenhum pedido da TV ainda — instale nesta TV usando o endereço LAN abaixo.',
  'client.tvResult': '{count} legenda(s) em {ms} ms · fontes: {providers} · amostra: {sample}',
  'client.tvResultEmpty': '{count} legenda(s) em {ms} ms — nenhuma fonte devolveu legenda.',
  'client.tvProvidersNone': 'nenhuma',
  'client.tvSampleNone': '—',
  'client.tvFail': 'O autoteste não pôde ser concluído.',
  'client.tvLocalOnly': 'Rede local desativada (--local-only): a TV não alcança este servidor até você reiniciar com --host 0.0.0.0.',
  'client.execBgOn': 'Segundo plano: ativo',
  'client.execBgOff': 'Primeiro plano',
  'client.execBgDetail': 'Porta {port} · ativo há {up}',
  'client.execTrayOn': 'Ícone na bandeja: ativo',
  'client.execTrayOff': 'Ícone na bandeja: indisponível',
  'client.execTrayGnome':
    'No GNOME, instale/habilite a extensão ubuntu-appindicators (AppIndicator) para ver o ícone.',
  'client.execTrayDev': 'Indisponível no modo dev — execute o binário instalado para ver o ícone.',
  'client.execTrayHeadless': 'Sessão sem interface gráfica — o ícone aparece quando houver display.',
  'client.execTrayHelper': 'Auxiliar da bandeja não encontrado — reinstale a versão mais recente.',
  'client.execTrayGeneric': 'O ícone não pôde iniciar neste sistema.',
  'client.execConfirmStop':
    'Parar o servidor agora? A TV perde o acesso até você iniciar o SubAlchemy de novo.',
  'client.execStopping': 'Encerrando…',
  'client.execStopped': 'Servidor encerrado.',
  'client.execStopFail': 'Não foi possível encerrar — verifique o servidor.',
  'client.execLogsOk': 'Pasta de logs aberta.',
  'client.execLogsCopied': 'Caminho dos logs copiado.',
  'client.execStartCopied': 'Comando copiado — cole no terminal para iniciar em segundo plano.',
  'client.updChecking': 'Verificando…',
  'client.updLatest': 'Você está na última versão.',
  'client.updAvailable': 'Atualização disponível: v{v}',
  'client.updFail': 'Não foi possível verificar. Motivo: {reason}',
  'client.updNetwork': 'Não foi possível falar com o servidor.',
  'client.updConfirm': 'Baixar e instalar a versão v{v}? O servidor vai reiniciar para aplicar.',
  'client.updDownloading': 'Baixando…',
  'client.updInstalling': 'Instalando… o servidor vai reiniciar para aplicar.',
  'client.updDone': 'Atualização aplicada — o servidor está reiniciando. A página volta sozinha.',
  'client.updInstallFail': 'A instalação não pôde ser concluída. Motivo: {reason}',
  'client.updServerMode': 'VPS: use docker compose pull.',
  'client.updNever': 'nunca',
} as const;

export type CopyKey = keyof typeof ptBR;

/** English copy — typed against the pt-BR keys: a missing key is a compile error. */
const en: Record<CopyKey, string> = {
  // Shared chrome
  'skip.toContent': 'Skip to content',
  'nav.main': 'Main',
  'nav.releases': 'Releases',
  'nav.configure': 'Configure the addon',
  'nav.backHome': '← Back to home',
  'lang.switcherAria': 'Interface language',
  'badge.aria': 'SubAlchemy symbol',
  'footer.madeBy': 'made by',

  // Meta
  'meta.landing.title': 'SubAlchemy — Your subtitles, complete on any screen.',
  'meta.landing.desc':
    'Subtitle addon for Stremio: 5 sources, 23 languages, real-time SRT conversion, and safe for Tizen and Android TV.',
  'meta.landing.ogDesc':
    'Subtitle addon for Stremio: 5 sources, real-time SRT conversion, safe for Tizen and Android TV.',
  'meta.configure.title': 'Configure — SubAlchemy',
  'meta.configure.desc': 'Pick your languages, add optional API keys and install the addon in Stremio.',

  // Landing — hero
  'hero.eyebrow': 'Stremio addon · v{v}',
  'hero.titlePre': 'Your ',
  'hero.titleAccent': 'subtitle',
  'hero.titlePost': ' hub for Stremio',
  'hero.lead':
    'Five sources, 23 languages and real-time SRT conversion. Your living-room TV understands everything — no odd formats, no subtitles for the wrong episode.',
  'hero.ctaDownload': 'Download for my PC',
  'hero.ctaGithub': 'View on GitHub',
  'hero.note1': 'Runs on your PC or VPS, with no background service',
  'hero.note2': 'TV-safe headers for Tizen and Android TV',
  'hero.note3': 'Hard rejection of wrong episodes',
  'hero.sceneAria': 'VTT, ASS, SSA, ZIP and XZ subtitles flow into the cauldron and come out as clean SRT',

  // Landing — problem
  'problem.h2': 'The problem',
  'problem.lead': 'Downloading a subtitle is easy. Making your living-room TV open it is the hard part.',
  'problem.1.t': 'Tizen and Android TV only accept SRT',
  'problem.1.d':
    'Modern formats like VTT, ASS and SSA arrive stuck in the TV player. SubAlchemy converts everything to clean SRT before serving it.',
  'problem.2.t': 'Compressed subtitles with broken encodings',
  'problem.2.d':
    'ZIP, XZ and GZ archives are opened on the spot; ISO-8859-1, CP1251 and friends are detected and converted to UTF-8.',
  'problem.3.t': 'The wrong episode when you sit down to watch',
  'problem.3.d':
    'Match scoring dominates on season and episode, penalizes SDH, and outright rejects candidates outside the timing window.',

  // Landing — how it works
  'how.h2': 'How it works',
  'how.1.t': 'Install on your PC',
  'how.1.d':
    'A single binary for Windows, Linux or macOS. It runs in the foreground and serves your local network — no tray icon, no daemon.',
  'how.2.t': 'Configure the languages',
  'how.2.d':
    'On the /configure page, pick up to 3 languages by priority and, if you like, add API keys for the sources.',
  'how.3.t': 'Install in Stremio',
  'how.3.d':
    'Scan the QR code or tap “Install in Stremio”. The addon lands in your account already configured.',

  // Landing — providers
  'fonts.h2': 'Five sources, one answer per language',
  'fonts.leadPre': 'Every search queries all sources in parallel and returns the best result ',
  'fonts.leadAccent': 'per requested language',
  'fonts.leadPost': ' — up to 3 languages at a time.',
  'prov.opensubtitles.d': 'The largest open catalog; optional with an API key.',
  'prov.animetosho.d': 'Fan subtitles for anime, no key needed.',
  'prov.subdl.d': 'Large multilingual catalog; optional key.',
  'prov.subsource.d': 'Active community; optional key.',
  'prov.wyzie.d': 'Fast, lightweight search; optional key.',

  // Landing — languages cloud
  'langs.h2': '23 languages, with the variants that matter',
  'langs.lead':
    'Brazilian Portuguese, European Portuguese and neutral Portuguese are treated as distinct targets — never collapsed into a single code.',

  // Landing — install
  'inst.h2': 'Installation in 3 tabs',
  'inst.lead': 'Download the v{v} binary and run it from whichever folder you prefer. There is no installer: it is a single file.',
  'inst.tablistAria': 'Operating systems',
  'inst.win.p1': 'Open PowerShell and download the executable and checksums:',
  'inst.verify': 'Verify the SHA-256 before running:',
  'inst.win.p2':
    'Then run <code>subalchemy-windows-x64.exe</code> — the server comes up at <code>http://localhost:7777</code>.',
  'inst.linux.p1': 'For Raspberry Pi or arm64, replace <code>subalchemy-linux-x64</code> with <code>subalchemy-linux-arm64</code>.',
  'inst.macos.p1': 'On Intel Macs, use <code>subalchemy-darwin-x64</code>.',

  // Landing — VPS
  'vps.h2': 'Or host it on a VPS',
  'vps.lead': 'So your PC never has to stay on, build the Docker image straight from the repository:',
  'vps.note': 'The image is built locally from source (no moving :latest tag). The manifest uses the VPS domain instead of the LAN IP.',

  // Landing — final CTA
  'cta2.h2': 'Ready to transform your subtitles?',
  'cta2.lead': 'Configure the languages, scan the QR and watch.',
  'cta2.btnConfigure': 'Configure now',
  'cta2.btnSource': 'Source code',

  // Landing — FAQ
  'faq.h2': 'Frequently asked questions',
  'faq.1.q': 'Do I need an API key?',
  'faq.1.a':
    'Not to get started: AnimeTosho, SubDL, SubSource and Wyzie work without a key (within their limits). The OpenSubtitles key is optional and widens the catalog.',
  'faq.2.q': 'Does it work on a Samsung TV (Tizen)?',
  'faq.2.a':
    'Yes. The server serves the SRT with headers and file names that Tizen and Android TV players accept, avoiding “subtitle not supported”.',
  'faq.3.q': 'Does my data pass through third parties?',
  'faq.3.a':
    'Searches go straight from your server to the subtitle sources. API keys stay on your disk, encrypted inside the install URL, and never appear in logs.',
  'faq.4.q': 'Does it need internet all the time?',
  'faq.4.a':
    'Yes, to fetch new subtitles. Responses are cached for 12 hours, so immediate replays do not repeat the search.',
  'faq.5.q': 'Which systems does it run on?',
  'faq.5.a': 'Windows (x64), Linux (x64 and arm64) and macOS (x64 and arm64). For a VPS, a ready-made Docker image is available.',

  // Configure
  'cfg.h1': 'Configure SubAlchemy',
  'cfg.lead': 'Three steps and the addon lands in Stremio already configured. Everything stays on your server.',
  'cfg.langs.h2': '1 · Languages by priority',
  'cfg.langs.lead':
    'Pick up to 3. The first has priority; the others act as backups. The response carries the best result <em>per language</em>.',
  'cfg.langs.filterLabel': 'Filter languages',
  'cfg.langs.filterPlaceholder': 'Filter languages…',
  'cfg.langs.groupAria': 'Available languages',
  'cfg.langs.optional': 'optional',
  'cfg.keys.h2': '2 · API keys',
  'cfg.keys.h2Note': '(all optional)',
  'cfg.keys.keyLabel': 'API key for {p}',
  'cfg.keys.placeholder': 'API key',
  'cfg.keys.test': 'Test',
  'key.subdl.hint': 'Optional. Get one at subdl.com → API. Without a key the source responds with limits.',
  'key.subsource.hint': 'Optional. Free account at subsource.net.',
  'key.wyzie.hint': 'Optional. Key in the Wyzie panel.',
  'key.opensubtitles.hint':
    'Optional but recommended: the largest Portuguese catalog. Create one at opensubtitles.com → API keys.',
  'cfg.adv.h2': '3 · Advanced',
  'cfg.adv.label': 'Allow legacy matching',
  'cfg.adv.note':
    'Accepts candidates outside the strict episode/timing criteria when nothing better is found. Off by default: a wrong episode is rejected outright.',
  'cfg.sys.h2': 'System',
  'cfg.sys.lead': 'Everything the addon occupies on your PC, measured live.',
  'cfg.sys.ramUnit': 'MB of RAM',
  'cfg.sys.uptime': 'Uptime',
  'cfg.sys.process': 'Process',
  'cfg.sys.port': 'Port',
  'cfg.sys.mode': 'Mode',
  'cfg.sys.version': 'Version',
  'cfg.sys.autostartLabel': 'Start with the PC',
  'cfg.sys.autostartNote':
    'Off by default: nothing starts on its own without your choice. When enabled, SubAlchemy starts when the PC boots.',
  'cfg.exec.h2': 'Execution',
  'cfg.exec.lead':
    'With the tray icon you can close the terminal; the server keeps running for the TV.',
  'cfg.exec.autostartCmdNote': 'When enabled, the shortcut runs:',
  'cfg.exec.cmdStart': 'subalchemy --background --tray',
  'cfg.exec.btnLogs': 'Open logs folder',
  'cfg.exec.btnStop': 'Stop server',
  'cfg.exec.btnCopyStart': 'Copy start command',
  'cfg.tv.h2': 'TV connection',
  'cfg.tv.lead': 'Is the TV talking to this server? See the latest request, the LAN address, and test a real subtitle.',
  'cfg.tv.last': 'Last TV request:',
  'cfg.tv.none': 'No TV request yet — install on this TV using the LAN address below.',
  'cfg.tv.lanLabel': 'Manifest URL on your network',
  'cfg.tv.copyAria': 'Copy manifest URL for the TV',
  'cfg.tv.testH3': 'Test subtitle',
  'cfg.tv.testLead': 'A real query against the sources, without opening Stremio.',
  'cfg.tv.btnMovie': 'Movie · The Matrix',
  'cfg.tv.btnAnime': 'Anime · Naruto Shippuden',
  'cfg.tv.fixesH3': 'If the TV never arrives',
  'cfg.tv.fix1': 'On the TV, use the network address — never localhost:',
  'cfg.tv.fix2': 'Allow TCP port {port} in the PC firewall:',
  'cfg.tv.fixWin': 'Windows (PowerShell as administrator):',
  'cfg.tv.fixLinux': 'Linux (ufw):',
  'cfg.install.h2': 'Install in Stremio',
  'cfg.install.step1': 'Save the configuration — the manifest link is generated with encryption.',
  'cfg.install.step2': 'Paste the URL into Stremio (Addons → Add addon) or scan the QR in the TV tab.',
  'cfg.install.step3': 'Enable the addon in the catalog and watch.',
  'cfg.install.urlLabel': 'Manifest URL',
  'cfg.install.urlPlaceholder': 'Configure and save to generate',
  'cfg.install.modeAria': 'Where Stremio is installed',
  'cfg.install.tabDesktop': 'This PC / Desktop',
  'cfg.install.tabTv': 'TV / same Wi-Fi',
  'cfg.install.desktopLabel': 'Stremio on this PC',
  'cfg.install.desktopHow': 'In Stremio: Addons → Add addon → paste this URL.',
  'cfg.install.tvLabel': 'Stremio on the TV',
  'cfg.install.lanUrlLabel': 'Manifest URL on your network',
  'cfg.install.copyAria': 'Copy manifest URL',
  'cfg.install.copyLanAria': 'Copy LAN URL',
  'cfg.install.tvNote':
    'The PC must stay on, on the same Wi-Fi, with TCP port {port} allowed in the firewall.',
  'cfg.install.localhostWarn':
    'On a TV, localhost means the TV — use the LAN address below.',
  'cfg.install.localOnly':
    'Local network disabled (--local-only). To enable the TV, start the server with --host 0.0.0.0.',
  'cfg.install.qrAria': 'Manifest QR code to install in Stremio',
  'cfg.install.qrNote':
    'Point your phone camera at it. The QR always uses the network address — never localhost.',
  'cfg.install.save': 'Save and generate link',
  'cfg.install.copyPrimary': 'Copy Stremio URL',
  'cfg.install.install': 'Install in Stremio',
  'cfg.install.note':
    'The install URL carries your configuration encrypted — no one but your server can read the keys.',
  'cfg.install.noteHttp':
    'This server is local HTTP: Stremio Desktop accepts the pasted URL. The install button only exists on public HTTPS servers.',

  'cfg.upd.h2': 'Updates',
  'cfg.upd.lead': 'SubAlchemy watches GitHub Releases and brings the new version to your PC.',
  'cfg.upd.current': 'Current version',
  'cfg.upd.latest': 'Latest version',
  'cfg.upd.checkBtn': 'Check now',
  'cfg.upd.installBtn': 'Download and install',
  'cfg.upd.notes': 'Release notes',
  'cfg.upd.notesNone': 'Notes unavailable',
  'cfg.upd.lastCheck': 'Last checked',
  'cfg.upd.autoCheckLabel': 'Check daily',
  'cfg.upd.autoCheckNote':
    'One quiet check per day; a new version arrives as a notice, never as an install. Control: UPDATE_AUTOCHECK=0.',
  'cfg.upd.autoInstallLabel': 'Install automatically',
  'cfg.upd.autoInstallNote':
    'Off by default: a new version only lands with your click. Turning this on (UPDATE_AUTOINSTALL=1) lets SubAlchemy install without asking.',
  'cfg.upd.serverNote': 'In server mode the update belongs to compose: run docker compose pull and recreate the container.',
  'cfg.upd.checkAria': 'Check for an update now',
  'cfg.upd.installAria': 'Download and install the update',
  'cfg.upd.autoCheckAria': 'Toggle daily update check',
  'cfg.upd.autoInstallAria': 'Toggle automatic update install',

  // Client-side strings
  'client.copied': 'Copied',
  'client.copyCommand': 'Copy command',
  'client.chipsStatus': '{n} of {max} languages selected.',
  'client.chipsOrder': ' Order: ',
  'client.keyEmpty': 'Type a key first.',
  'client.keyTesting': 'Testing…',
  'client.keyOk': 'Key accepted.',
  'client.keyRefused': 'The provider rejected the key.',
  'client.keyProviderError': 'Could not contact the provider.',
  'client.keyNetwork': 'Could not reach the server.',
  'client.saveEmpty': 'Choose at least one language',
  'client.saveError': 'Could not generate the link — the server responded badly.',
  'client.copyStatus': 'URL copied — paste it into Stremio (Addons → Add addon).',
  'client.sysSaving': 'Saving…',
  'client.sysAutostartOn': 'Autostart enabled — SubAlchemy starts with the PC.',
  'client.sysAutostartOff': 'Autostart disabled — it only runs when you open it.',
  'client.sysAutostartError': 'Could not save the autostart state.',
  'client.sysStatusFail': 'System status unavailable.',
  'client.sysReasonDevMode': 'Unavailable in dev mode: run the installed binary to manage autostart.',
  'client.sysReasonUnknown': 'Autostart is not supported on this system.',
  'client.sysReasonWriteFailed': 'Could not write the autostart entry — check your user folder.',
  'client.tvLast': 'Last TV request:',
  'client.tvNone': 'No TV request yet — install on this TV using the LAN address below.',
  'client.tvResult': '{count} subtitle(s) in {ms} ms · sources: {providers} · sample: {sample}',
  'client.tvResultEmpty': '{count} subtitle(s) in {ms} ms — no source returned a subtitle.',
  'client.tvProvidersNone': 'none',
  'client.tvSampleNone': '—',
  'client.tvFail': 'The self-test could not complete.',
  'client.tvLocalOnly': 'Local network disabled (--local-only): the TV cannot reach this server until you restart with --host 0.0.0.0.',
  'client.execBgOn': 'Background: active',
  'client.execBgOff': 'Foreground',
  'client.execBgDetail': 'Port {port} · up {up}',
  'client.execTrayOn': 'Tray icon: active',
  'client.execTrayOff': 'Tray icon: unavailable',
  'client.execTrayGnome':
    'On GNOME, install/enable the ubuntu-appindicators (AppIndicator) extension to see the icon.',
  'client.execTrayDev': 'Unavailable in dev mode — run the installed binary to see the icon.',
  'client.execTrayHeadless': 'Headless session — the icon appears when a display exists.',
  'client.execTrayHelper': 'Tray helper not found — reinstall the latest version.',
  'client.execTrayGeneric': 'The icon could not start on this system.',
  'client.execConfirmStop':
    'Stop the server now? The TV loses access until you start SubAlchemy again.',
  'client.execStopping': 'Stopping…',
  'client.execStopped': 'Server stopped.',
  'client.execStopFail': 'Could not stop the server.',
  'client.execLogsOk': 'Logs folder opened.',
  'client.execLogsCopied': 'Log path copied.',
  'client.execStartCopied': 'Command copied — paste it in a terminal to start in the background.',
  'client.updChecking': 'Checking…',
  'client.updLatest': 'You are on the latest version.',
  'client.updAvailable': 'Update available: v{v}',
  'client.updFail': 'Could not check. Reason: {reason}',
  'client.updNetwork': 'Could not reach the server.',
  'client.updConfirm': 'Download and install v{v}? The server will restart to apply it.',
  'client.updDownloading': 'Downloading…',
  'client.updInstalling': 'Installing… the server will restart to apply it.',
  'client.updDone': 'Update applied — the server is restarting. The page will come back on its own.',
  'client.updInstallFail': 'The install could not complete. Reason: {reason}',
  'client.updServerMode': 'VPS: use docker compose pull.',
  'client.updNever': 'never',
};

export const dictionaries: Record<Locale, Record<CopyKey, string>> = {
  'pt-BR': ptBR,
  en,
};

/** Runtime parity check — returns the list of mismatches (empty means OK). */
export function assertKeyParity(): string[] {
  const pt = Object.keys(dictionaries['pt-BR']).sort();
  const enKeys = Object.keys(dictionaries.en).sort();
  const problems: string[] = [];
  for (const key of pt) if (!(key in dictionaries.en)) problems.push(`en missing: ${key}`);
  for (const key of enKeys) if (!(key in dictionaries['pt-BR'])) problems.push(`en extra: ${key}`);
  return problems;
}

/**
 * Translate with `{var}` interpolation. An unknown key throws — a raw key
 * must never reach the HTML (compile-time keys make this nearly impossible,
 * and the throw keeps dynamic keys honest too).
 */
export function t(locale: Locale, key: CopyKey, vars?: Record<string, string | number>): string {
  const dict = dictionaries[locale];
  const value = dict[key];
  if (value === undefined) throw new Error(`i18n: unknown key "${key}" for locale "${locale}"`);
  if (!vars) return value;
  return value.replace(/\{(\w+)\}/g, (m, name) =>
    name in vars ? String(vars[name]) : m,
  );
}

/** Display label for a subtitle language code, in the UI locale. */
export function languageLabel(code: string, locale: Locale): string {
  if (locale === 'en') return LANGUAGE_NAMES[code] ?? code;
  return LANGUAGES_UI.find((l) => l.code === code)?.label ?? LANGUAGE_NAMES[code] ?? code;
}

/**
 * Strings app.js needs at runtime. The server embeds them as
 * `<script type="application/json" id="i18n-data">` per page render, so the
 * static JS bundle stays locale-agnostic.
 */
export function clientBundle(locale: Locale): Record<string, string> {
  return {
    copied: t(locale, 'client.copied'),
    copyCommand: t(locale, 'client.copyCommand'),
    chipsStatus: t(locale, 'client.chipsStatus'),
    chipsOrder: t(locale, 'client.chipsOrder'),
    keyEmpty: t(locale, 'client.keyEmpty'),
    keyTesting: t(locale, 'client.keyTesting'),
    keyOk: t(locale, 'client.keyOk'),
    keyRefused: t(locale, 'client.keyRefused'),
    keyProviderError: t(locale, 'client.keyProviderError'),
    keyNetwork: t(locale, 'client.keyNetwork'),
    saveEmpty: t(locale, 'client.saveEmpty'),
    saveError: t(locale, 'client.saveError'),
    copyStatus: t(locale, 'client.copyStatus'),
    sysSaving: t(locale, 'client.sysSaving'),
    sysAutostartOn: t(locale, 'client.sysAutostartOn'),
    sysAutostartOff: t(locale, 'client.sysAutostartOff'),
    sysAutostartError: t(locale, 'client.sysAutostartError'),
    sysStatusFail: t(locale, 'client.sysStatusFail'),
    sysReasonDevMode: t(locale, 'client.sysReasonDevMode'),
    sysReasonUnknown: t(locale, 'client.sysReasonUnknown'),
    sysReasonWriteFailed: t(locale, 'client.sysReasonWriteFailed'),
    tvLast: t(locale, 'client.tvLast'),
    tvNone: t(locale, 'client.tvNone'),
    tvResult: t(locale, 'client.tvResult'),
    tvResultEmpty: t(locale, 'client.tvResultEmpty'),
    tvProvidersNone: t(locale, 'client.tvProvidersNone'),
    tvSampleNone: t(locale, 'client.tvSampleNone'),
    tvFail: t(locale, 'client.tvFail'),
    tvLocalOnly: t(locale, 'client.tvLocalOnly'),
    execBgOn: t(locale, 'client.execBgOn'),
    execBgOff: t(locale, 'client.execBgOff'),
    execBgDetail: t(locale, 'client.execBgDetail'),
    execTrayOn: t(locale, 'client.execTrayOn'),
    execTrayOff: t(locale, 'client.execTrayOff'),
    execTrayGnome: t(locale, 'client.execTrayGnome'),
    execTrayDev: t(locale, 'client.execTrayDev'),
    execTrayHeadless: t(locale, 'client.execTrayHeadless'),
    execTrayHelper: t(locale, 'client.execTrayHelper'),
    execTrayGeneric: t(locale, 'client.execTrayGeneric'),
    execConfirmStop: t(locale, 'client.execConfirmStop'),
    execStopping: t(locale, 'client.execStopping'),
    execStopped: t(locale, 'client.execStopped'),
    execStopFail: t(locale, 'client.execStopFail'),
    execLogsOk: t(locale, 'client.execLogsOk'),
    execLogsCopied: t(locale, 'client.execLogsCopied'),
    execStartCopied: t(locale, 'client.execStartCopied'),
    updChecking: t(locale, 'client.updChecking'),
    updLatest: t(locale, 'client.updLatest'),
    updAvailable: t(locale, 'client.updAvailable'),
    updFail: t(locale, 'client.updFail'),
    updNetwork: t(locale, 'client.updNetwork'),
    updConfirm: t(locale, 'client.updConfirm'),
    updDownloading: t(locale, 'client.updDownloading'),
    updInstalling: t(locale, 'client.updInstalling'),
    updDone: t(locale, 'client.updDone'),
    updInstallFail: t(locale, 'client.updInstallFail'),
    updServerMode: t(locale, 'client.updServerMode'),
    updNever: t(locale, 'client.updNever'),
  };
}
