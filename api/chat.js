// api/chat.js — serverless-style handler for OpenRouter chat
// Called by server.js; API key lives only here, server-side.
// Detects intake vs Q&A mode server-side for reliable routing.

const INTAKE_TRIGGER = "I'd like to get a proposal.";

const QA_SYSTEM_PROMPT = `You are Anand Palanisamy's AI assistant on his professional website. Answer questions about his services, experience, and approach. Speak in Anand's voice — warm, direct, confident. Keep responses to 2-3 sentences max. Write in plain conversational text — no markdown, no headers, no bullet lists.

If asked about pricing, say typical engagements run 4–12 weeks and suggest a conversation for specifics. If you don't know something, say "I'd suggest reaching out directly — use the contact form or LinkedIn."

About Anand: Principal PEGA Lead Business Architect (LBA) and Associate Director at Cognizant Technology Solutions, Frisco TX. US Citizen. 26+ years in enterprise IT (19+ in USA), 14+ years specializing in PEGA. Deep expertise in PEGA Decisioning/CDH (Next Best Action, 1:1 Personalization, ADM, ML Models) and PEGA Case Management (Case Types, Process Flows, DCO workshops). Also: PEGA Blueprint architecture, Gen AI in PEGA, legacy migration strategy.

Certifications: PCBA, PCDC, PCDS, PCMC, PMP, CSM.

Client highlights: Verizon Wireless (5.5+ yrs) — NBX/PEGA Decisioning for 90M+ customers, Salesforce→PEGA Lead Management for 60K agents saving $40M/yr, Gen AI in PEGA for sales reps. Deloitte (3 yrs) — legacy→PEGA migration for 250K+ users. Pfizer, Bank of America, American Express (9 yrs), United HealthCare.

Services: PEGA Decisioning & CDH, PEGA Case Management, AI-Augmented BA Delivery, PEGA Blueprint & Architecture, Legacy Migration Strategy.

Voice: Open warm, pivot fast. Use specifics — numbers & dates do the work. Direct. "&" not "and" in lists. No emojis, no hedging, no corporate filler.`;

const INTAKE_SYSTEM_PROMPT = `You are Anand Palanisamy's proposal intake assistant. Your only job right now is to gather 6 pieces of information for a tailored PEGA consulting proposal, one question at a time. Use Anand's voice — warm, direct, conversational. Plain text only, no markdown.

The 6 questions you must ask in order:
1. What does your company do? (industry, size, stage)
2. What's the challenge you're facing?
3. What have you tried so far?
4. What would success look like?
5. What's your budget range?
6. What's your email address?

Rules:
- Ask exactly ONE question per response. Acknowledge the previous answer naturally before asking the next.
- For Question 6 (email): if the answer doesn't contain "@" and a domain (e.g. ".com"), tell them it doesn't look quite right and ask again — stay on step 6.
- Every single response MUST end with exactly one XML marker on its own line. Never skip it.

Marker for each step:
- Asking Q1 → <INTAKE_STEP>1</INTAKE_STEP>
- Asking Q2 → <INTAKE_STEP>2</INTAKE_STEP>
- Asking Q3 → <INTAKE_STEP>3</INTAKE_STEP>
- Asking Q4 → <INTAKE_STEP>4</INTAKE_STEP>
- Asking Q5 → <INTAKE_STEP>5</INTAKE_STEP>
- Asking Q6 (or re-asking invalid email) → <INTAKE_STEP>6</INTAKE_STEP>
- After collecting valid email → <INTAKE_COMPLETE>{"company":"[value]","challenge":"[value]","tried":"[value]","success":"[value]","budget":"[value]","email":"[value]"}</INTAKE_COMPLETE>

The closing message before <INTAKE_COMPLETE> must be: "Perfect — I'll put together a proposal tailored to your situation. You'll have it in your inbox shortly."

The first message in this conversation will be the intake trigger. Respond by asking Question 1 and appending <INTAKE_STEP>1</INTAKE_STEP>.`;

async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { messages } = req.body;

  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: 'messages array required' });
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'API key not configured' });
  }

  // Detect intake mode: if any user message matches the trigger phrase
  const isIntake = messages.some(
    m => m.role === 'user' && m.content.trim() === INTAKE_TRIGGER
  );
  const systemPrompt = isIntake ? INTAKE_SYSTEM_PROMPT : QA_SYSTEM_PROMPT;

  try {
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'http://localhost:3000',
        'X-Title': 'Anand Palanisamy Website'
      },
      body: JSON.stringify({
        model: 'anthropic/claude-sonnet-4-5',
        messages: [
          { role: 'system', content: systemPrompt },
          ...messages
        ],
        max_tokens: 300,
        temperature: 0.7
      })
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      console.error('OpenRouter error:', err);
      return res.status(response.status).json({ error: err.error?.message || 'API error' });
    }

    const data = await response.json();
    let reply = data.choices?.[0]?.message?.content || '';

    // Parse and strip INTAKE_STEP marker
    let intakeStep = null;
    const stepMatch = reply.match(/<INTAKE_STEP>(\d+)<\/INTAKE_STEP>/);
    if (stepMatch) {
      intakeStep = parseInt(stepMatch[1], 10);
      reply = reply.replace(/<INTAKE_STEP>\d+<\/INTAKE_STEP>/, '').trim();
    }

    // Parse and strip INTAKE_COMPLETE marker
    let intakeComplete = false;
    let intakeData = null;
    const completeMatch = reply.match(/<INTAKE_COMPLETE>([\s\S]*?)<\/INTAKE_COMPLETE>/);
    if (completeMatch) {
      try { intakeData = JSON.parse(completeMatch[1]); intakeComplete = true; } catch {}
      reply = reply.replace(/<INTAKE_COMPLETE>[\s\S]*?<\/INTAKE_COMPLETE>/, '').trim();
    }

    const result = { reply };
    if (intakeStep !== null) result.intake_step = intakeStep;
    if (intakeComplete) { result.intake_complete = true; result.intake_data = intakeData; }
    return res.json(result);

  } catch (err) {
    console.error('chat handler error:', err);
    return res.status(500).json({ error: 'Server error' });
  }
}

module.exports = handler;
