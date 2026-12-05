# Tchat Love Club — Decodificador

A interface abre em /decodeur-ia/ e usa /api/decodeur. O Cloudflare Workers AI é o principal; o Groq é um fallback opcional. Não há chamadas ao Gemini nesta versão.

## Configuração protegida na Vercel

- Cloudflare: conta com plano gratuito confirmado, CLOUDFLARE_ACCOUNT_ID e token CLOUDFLARE_AI_TOKEN restrito ao Workers AI.
- Contador Redis: UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN e QUOTA_SALT no servidor.
- Groq: depois de validar plano gratuito, privacidade e modelo na conta, cadastrar GROQ_API_KEY e habilitar DECODER_GROQ_FALLBACK=1. Por padrão fica desligado.
- Modelos opcionais: CLOUDFLARE_AI_MODEL e GROQ_MODEL. Os padrões devem ser verificados na conta antes do lançamento.
- Mantenha chaves no painel da Vercel. Faça um novo deploy após mudanças de configuração.

Cada análise devolve três sugestões e conta apenas uma vez, mesmo se precisar do fallback. São três análises bem-sucedidas por dia, no horário de Paris. Se ambos os provedores falharem, a análise não consome uma vaga quando o armazenamento está disponível. Na prévia, a cota é por IP; antes de liberar para compradores, vincule a cota à sessão autenticada do cliente. A autenticação da Vercel protege a prévia, não substitui a validação da compra em produção.

Teste local: node --test test/*.test.mjs. O teste imita os provedores e o Redis sem enviar conversas reais. Depois de configurar os serviços, valide a qualidade do francês, o teto de custo, o aviso de privacidade e o acesso em navegador limpo.
