// Where data is processed, from configuration — never hardcoded on a page.
// SUPABASE_REGION: the Supabase project's AWS region (Supabase dashboard → Project Settings →
// General), e.g. "eu-west-1". VERCEL_REGION is set by Vercel at runtime (e.g. "fra1").

const AWS_REGIONS: Record<string, string> = {
  "eu-central-1": "Frankfurt, Germany",
  "eu-central-2": "Zurich, Switzerland",
  "eu-west-1": "Ireland",
  "eu-west-2": "London, United Kingdom",
  "eu-west-3": "Paris, France",
  "eu-north-1": "Stockholm, Sweden",
  "eu-south-1": "Milan, Italy",
  "us-east-1": "N. Virginia, United States",
  "us-east-2": "Ohio, United States",
  "us-west-1": "N. California, United States",
  "us-west-2": "Oregon, United States",
  "ca-central-1": "Canada",
  "ap-southeast-1": "Singapore",
  "ap-southeast-2": "Sydney, Australia",
  "ap-northeast-1": "Tokyo, Japan",
  "ap-northeast-2": "Seoul, South Korea",
  "ap-south-1": "Mumbai, India",
  "sa-east-1": "São Paulo, Brazil",
}

const VERCEL_REGIONS: Record<string, string> = {
  fra1: "Frankfurt, Germany",
  cdg1: "Paris, France",
  dub1: "Dublin, Ireland",
  lhr1: "London, United Kingdom",
  arn1: "Stockholm, Sweden",
  iad1: "Washington, D.C., United States",
  cle1: "Cleveland, United States",
  pdx1: "Portland, United States",
  sfo1: "San Francisco, United States",
}

export type RegionInfo = { code: string | null; label: string }

function describe(code: string | undefined, names: Record<string, string>): RegionInfo {
  const c = code?.trim()
  if (!c) return { code: null, label: "Not configured" }
  const name = names[c.toLowerCase()]
  return { code: c, label: name ? `${name} (${c})` : c }
}

export function getDatabaseRegion(env: Record<string, string | undefined> = process.env): RegionInfo {
  return describe(env.SUPABASE_REGION, AWS_REGIONS)
}

export function getFunctionsRegion(env: Record<string, string | undefined> = process.env): RegionInfo {
  return describe(env.VERCEL_REGION, VERCEL_REGIONS)
}
