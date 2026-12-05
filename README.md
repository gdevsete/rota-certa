# Rota Certa

Aplicação Next.js para rastreamento de encomendas, pronta para implantação na Vercel. Cada entrega recebe um link exclusivo; o cliente confirma o CPF para ver o trajeto, enquanto o administrador cria viagens com origem, destino, motorista e paradas.

## Como a posição continua avançando

Cada viagem salva no Supabase o horário de início, a rota calculada, as paradas e a duração prevista. A página estima a posição e a velocidade a partir desses dados e do relógio atual. Assim, quando o cliente volta horas depois, o caminhão aparece mais adiante, mesmo sem uma tarefa em segundo plano rodando. Ainda não há integração com GPS de veículo.

## Configurar o banco Supabase

1. Crie um projeto no Supabase.
2. Abra **SQL Editor** e execute, nessa ordem, `supabase/migrations/001_shipments.sql`, `supabase/migrations/002_driver_photos_and_unloading.sql` e `supabase/migrations/003_shipment_tracking_activation.sql`.
3. Em **Project Settings → API**, copie a Project URL e a chave **service_role**. Nunca coloque a service role key em código público.
4. Configure `ADMIN_EMAIL`, uma senha forte e única em `ADMIN_PASSWORD` e `ADMIN_ALLOWED_IPS` com seu IP público. Gere `CPF_HASH_SECRET` com pelo menos 32 bytes aleatórios. Você pode gerar a chave localmente com `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Não compartilhe nem publique esses valores.
5. Opcionalmente configure `NOMINATIM_EMAIL` com um endereço de contato.

## Executar localmente

Requer Node.js 20.9 ou superior.

1. Copie `.env.example` para `.env.local` e preencha as variáveis acima.
2. No terminal, dentro desta pasta, execute `npm install` e depois `npm run dev`.
3. Abra http://localhost:3000. A demonstração usa o link `/rastreio/RC-2849-BR`; o CPF de demonstração é `529.982.247-25`.
4. Acesse `/admin` e entre com o `ADMIN_EMAIL` e `ADMIN_PASSWORD`. O painel não tem link na página pública e só aparece após a autenticação. Preencha os dados da entrega e, se quiser, escolha a foto do motorista (JPEG, PNG ou WebP, até 4 MB).
5. Em desenvolvimento local, o acesso administrativo só funciona pelo host `localhost`; em produção, o IP precisa estar em `ADMIN_ALLOWED_IPS`.

Sem credenciais do Supabase, a tela de demonstração continua disponível, mas o cadastro de viagens e as consultas aos seus próprios registros ficam desativados.

## Implantar na Vercel

1. Envie a pasta do projeto para um repositório GitHub.
2. Na Vercel, importe esse repositório como um projeto Next.js.
3. Em **Settings → Environment Variables**, cadastre estas variáveis em cada ambiente que usará (Production, Preview e/ou Development):
   - Obrigatórias: `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_ALLOWED_IPS` e `CPF_HASH_SECRET`.
   - Opcional: `NOMINATIM_EMAIL`, endereço de contato usado ao buscar cidades fora das sugestões.
   - Mantenha `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` e `CPF_HASH_SECRET` nas variáveis do servidor; nunca os publique no GitHub nem use o prefixo `NEXT_PUBLIC_`.
   - Informe em `ADMIN_ALLOWED_IPS` seu IP público IPv4/IPv6. Se ele mudar, atualize a variável na Vercel e faça novo deploy.
4. Faça o deploy. Ao conectar um domínio próprio mais tarde, use **Settings → Domains** na Vercel.

## Mapas, geocodificação e rotas

O mapa usa tiles do OpenStreetMap com atribuição visível. As rotas são solicitadas ao serviço público de demonstração OSRM, e cidades fora da lista de sugestões são encontradas pelo Nominatim. Esses endpoints públicos são úteis para protótipo, mas não oferecem garantia de disponibilidade ou capacidade para uso comercial. Antes de divulgar o serviço a muitos clientes, configure um provedor de mapas, geocodificação e rotas com SLA e revise seus termos e custos. Consulte as políticas de tiles do [OpenStreetMap](https://operations.osmfoundation.org/policies/tiles/) e a documentação do [OSRM](https://project-osrm.org/docs/v5.24.0/api/).

O cadastro pesquisa os 5.571 municípios listados pela API de localidades do [IBGE](https://servicodados.ibge.gov.br/api/v1/localidades/municipios) e calcula sugestões de paradas próximas ao trajeto rodoviário. As coordenadas das sedes municipais vêm do conjunto [Municípios Brasileiros](https://github.com/kelvins/Municipios-Brasileiros), distribuído sob a licença MIT, incluída em `lib/municipality-data-license.txt`. As sugestões são estimativas; revise as paradas antes de salvar a entrega.

## Escopo atual

- A posição, as paradas e a previsão são estimadas usando estrada real e duração prevista; o caminhão não representa a localização GPS em tempo real de um veículo.
- O painel em `/admin` exige um IP público autorizado em `ADMIN_ALLOWED_IPS`, o e-mail e a senha configurados no ambiente e cria uma sessão assinada em cookie HttpOnly, SameSite=Strict, com validade de oito horas. A API também exige o IP autorizado e a sessão para criar e gerenciar entregas. Links podem ser desativados e reativados; a exclusão remove a entrega do banco e impede novas consultas pelo link.
- O CPF é validado e armazenado como HMAC com chave secreta; o número em texto não é salvo no banco. A consulta por CPF é enviada no corpo de uma requisição POST, não na URL.
- Cada página privada consulta uma única entrega pelo código do link e pelo hash do CPF. Não há consulta pública por código isolado nem busca de entregas apenas pelo CPF.


