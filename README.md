# BoraFut ⚽
Aplicativo mobile de gestão de futebol amador — React Native, Expo, TypeScript, Supabase/PostgreSQL.

## Versão 1.1.0

Para executar este repositório, instale as dependências com `npm ci`, copie
`.env.example` para `.env.local` e preencha a URL do projeto e a chave pública
do Supabase. Inicie com `npm start` ou `npx expo start --web`.

No Supabase, execute [schema.sql](./supabase/schema.sql) apenas em um banco novo
e depois aplique [athlete-keys.sql](./supabase/athlete-keys.sql). Em um banco
BoraFut já configurado, reaplique somente o segundo arquivo. O administrador
usa e-mail e senha; o mensalista pode entrar com a chave emitida no cadastro.

As instruções de bootstrap abaixo são do starter original.

## MVP 0.1
- Login de usuários previamente cadastrados no Supabase Auth.
- Administrador: jogadores ativos/inativos, mensalistas/avulsos, partidas, lista de presença, registro de gols, geração de cobranças e baixa integral manual por Pix/dinheiro/outro.
- Jogador vinculado: visualiza partidas e seus próprios registros financeiros, presença e gols; confirma/desiste antes do horário de início.
- Encerramento: todos os confirmados devem ser classificados; falta confirmada = R$ 5; avulso presente = tarifa da partida. Operação transacional e idempotente. Desistência antes do início não gera multa. Admin pode corrigir antes do encerramento.
- Mensalidades por competência: geração manual pelo administrador, sem duplicatas.
- Ranking administrativo de partidas encerradas; jogador vê seus próprios gols.
- RLS e RPCs limitam o acesso; não use service_role no aplicativo.

## Configuração Supabase
1. Crie projeto em https://supabase.com/dashboard.
2. No SQL Editor, execute uma vez `supabase/schema.sql` em um banco novo.
3. Em Authentication > Users, crie usuário administrador com e-mail e senha (confirmado). Copie o UUID.
4. Execute separadamente no SQL Editor: `insert into public.admins(user_id) values ('UUID_DO_ADMIN');` substituindo o UUID.
5. Para permitir acesso de jogador, cadastre-o pelo app, crie sua conta Auth e vincule: `update public.players set user_id='UUID_AUTH' where id='UUID_JOGADOR';`.
6. Desabilite cadastro público em Authentication se desejar acesso somente por convite. Não exponha dados reais em repositório público.
7. Copie Project URL e chave publishable (ou anon legada, nunca secret/service_role).

## Instalação Windows
Requisitos: Node.js LTS, Git, PowerShell, celular com Expo Go compatível com o SDK. Extraia o ZIP e abra a pasta `borafut-starter` no terminal.

```powershell
powershell -ExecutionPolicy Bypass -File .\setup.ps1
cd ..\BoraFut
notepad .env
npx expo start
```
O script cria uma pasta irmã `BoraFut`, inicializa o template Expo e instala dependências compatíveis. Preencha `.env` antes de iniciar. Leia o QR Code com Expo Go (Android) ou Câmera/Expo Go (iOS). Use `npx expo start --tunnel` caso a rede local bloqueie a conexão. O script não instala nada no Supabase.

### Instalação manual (macOS/Linux ou Windows)
Na pasta que contém `borafut-starter`, execute:
```sh
npx create-expo-app@latest BoraFut --template blank-typescript
cd BoraFut
npx expo install @supabase/supabase-js @react-native-async-storage/async-storage react-native-url-polyfill
```
Copie App.tsx, src/, supabase/, .env.example, .gitignore e README.md do starter para BoraFut. Duplique `.env.example` como `.env`, preencha e rode `npx expo start`.

## GitHub
Crie um repositório vazio chamado `borafut-mobile`. No diretório BoraFut:
```sh
git init
git add .
git commit -m "feat: initial BoraFut mobile MVP"
git branch -M main
git remote add origin https://github.com/SEU-USUARIO/borafut-mobile.git
git push -u origin main
```
Se o template já criou a origin, use `git remote set-url origin URL`. Confirme com `git status` que `.env` não será enviado. Não versionar credenciais, backups ou informações de jogadores.

# borafut

## Testes de aceite (a executar no seu ambiente)
1. Admin cria 1 mensalista de R$ 50 e 2 avulsos. Cria jogo com tarifa R$ 15 e início no passado para teste de fechamento; confirma os três como admin.
2. Mensalista e um avulso presentes; segundo avulso ausente. Registre 2 gols do mensalista. Encerrar: deve gerar R$ 15 e R$ 5 em cobranças, ranking com 2 gols. Encerrar outra vez via RPC não duplica valores.
3. Gere mensalidades duas vezes para a mesma competência: uma cobrança R$ 50. Total pendente R$ 70.
4. Baixe os R$ 15 por Pix: recebido R$ 15, pendente R$ 55.
5. Crie partida futura com uma vaga: confirme um jogador e tente confirmar outro, deve bloquear. Desista do primeiro antes do início e confirme o segundo.
6. Teste login de jogador: não deve ver cobranças de terceiros nem executar `close_match`, `generate_monthly` ou `pay_charge`. Jogador só consegue alterar sua própria confirmação antes do início.
7. Teste usuário não vinculado e usuário anônimo. Nenhuma informação de outros jogadores deve ser exposta.

## Escopo e próximos passos
Starter para um grupo de futebol. Sem suporte a múltiplos grupos, notificações, pagamento integrado, recuperação de senha na interface, estorno, pagamento parcial, isenção de multa após fechamento, relatórios por mês, lista coletiva/ranking público para jogadores ou edição completa de cadastro/partida. Admin controla lista coletiva e ranking. Jogador vê apenas seus próprios dados. Data digitada com fuso explícito. Para publicação, configure identificadores próprios no app.json e EAS Build, políticas de privacidade e contas de desenvolvedor Apple/Google. O pacote não foi compilado no Expo nem executado contra uma instância Supabase real; faça os testes acima antes de usar em produção.
