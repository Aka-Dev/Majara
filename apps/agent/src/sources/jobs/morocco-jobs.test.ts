import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { listRegisteredJobMarkets } from "./job-market-registry.js";
import {
  matchesMarketLocation,
  parseGreenhouseJobs,
  parseSmartRecruitersPostings,
} from "./morocco-ats.js";
import {
  isAntiBotChallenge,
  parseEmploiMaListingHtml,
  parseRekruteListingHtml,
} from "./morocco-portals.js";

describe("Moroccan job portal parsers", () => {
  it("extracts normalized Moroccan IT offers from ReKrute HTML", () => {
    const html = `
      <ul>
        <li class="post-id">
          <img alt="Atlas FinTech" />
          <a class="titreJob" href="/offre-emploi-senior-react-casablanca-12345.html">
            Développeur Full-Stack React / TypeScript (H/F)
          </a>
          <p>Casablanca - CDI - Télétravail hybride 3j/semaine - Client final</p>
        </li>
        <li class="post-id">
          <img alt="Sales Corp" />
          <a class="titreJob" href="/offre-commercial-999.html">Commercial Terrain</a>
          <p>Casablanca - Vente B2B</p>
        </li>
      </ul>
    `;

    const jobs = parseRekruteListingHtml(html, "https://www.rekrute.com", ["React", "TypeScript"], "MA");
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0]?.sourceType, "job");
    assert.equal(jobs[0]?.jobMeta?.market, "MA");
    assert.equal(jobs[0]?.jobMeta?.city, "Casablanca");
    assert.equal(jobs[0]?.jobMeta?.contractType, "CDI");
    assert.equal(jobs[0]?.jobMeta?.workMode, "hybrid");
    assert.equal(jobs[0]?.jobMeta?.employerType, "final_client");
  });

  it("extracts normalized offers from Emploi.ma HTML", () => {
    const html = `
      <div class="card-job">
        <h3><a href="/offre-emploi-maroc/ingenieur-nextjs-rabat-777">Ingénieur Next.js / Node.js Senior</a></h3>
        <div class="card-job-company">TechHub Rabat</div>
        <p>Rabat Technopolis · CDI · Hybride · ESN Nearshore</p>
      </div>
    `;

    const jobs = parseEmploiMaListingHtml(html, "https://www.emploi.ma", ["Next.js", "Node.js"], "MA");
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0]?.url, "https://www.emploi.ma/offre-emploi-maroc/ingenieur-nextjs-rabat-777");
    assert.equal(jobs[0]?.jobMeta?.city, "Rabat");
    assert.equal(jobs[0]?.jobMeta?.employerType, "esn_ssii");
  });

  it("detects anti-bot challenges cleanly so fetchers skip without bypassing", () => {
    assert.equal(isAntiBotChallenge(403, "Access denied"), true);
    assert.equal(isAntiBotChallenge(200, "<html><body>Just a moment... cf-turnstile</body></html>"), true);
    assert.equal(isAntiBotChallenge(200, "<html><body><li class='post-id'>Offer</li></body></html>"), false);
  });
});

describe("Moroccan & multi-country ATS parsers", () => {
  it("filters SmartRecruiters postings strictly to Morocco for market=MA", () => {
    const payload = {
      content: [
        {
          id: "job-ma-1",
          name: "Senior TypeScript & React Developer",
          company: { identifier: "SQLI", name: "SQLI" },
          location: { city: "Rabat", country: "ma", hybrid: true },
          releasedDate: new Date().toISOString(),
        },
        {
          id: "job-fr-2",
          name: "Senior TypeScript & React Developer",
          company: { identifier: "SQLI", name: "SQLI" },
          location: { city: "Lyon", country: "fr", hybrid: true },
          releasedDate: new Date().toISOString(),
        },
      ],
    };

    const maJobs = parseSmartRecruitersPostings(payload, "SQLI", "MA", ["TypeScript"]);
    assert.equal(maJobs.length, 1);
    assert.equal(maJobs[0]?.jobMeta?.city, "Rabat");
    assert.equal(maJobs[0]?.jobMeta?.workMode, "hybrid");

    const frJobs = parseSmartRecruitersPostings(payload, "SQLI", "FR", ["TypeScript"]);
    assert.equal(frJobs.length, 1);
    assert.equal(frJobs[0]?.jobMeta?.city, "Lyon");
  });

  it("filters Greenhouse boards for Morocco / Remote EMEA roles", () => {
    const payload = {
      jobs: [
        {
          id: 101,
          title: "AI Platform Engineer",
          absolute_url: "https://boards.greenhouse.io/acme/jobs/101",
          location: { name: "Remote - EMEA" },
          updated_at: new Date().toISOString(),
          content: "<p>Build LLM agents with TypeScript and PostgreSQL</p>",
        },
        {
          id: 102,
          title: "AI Platform Engineer",
          absolute_url: "https://boards.greenhouse.io/acme/jobs/102",
          location: { name: "San Francisco, CA (On-site)" },
          updated_at: new Date().toISOString(),
          content: "<p>On-site US only</p>",
        },
      ],
    };

    const jobs = parseGreenhouseJobs(payload, "Acme", "MA", ["AI", "TypeScript"]);
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0]?.jobMeta?.workMode, "remote");
    assert.equal(matchesMarketLocation("Casablanca, Morocco", undefined, "MA"), true);
    assert.equal(matchesMarketLocation("Austin, TX", "US", "MA"), false);
  });

  it("registers Morocco (MA) and multi-country expansion market packs", () => {
    const codes = listRegisteredJobMarkets().map((m) => m.code);
    assert.deepEqual(codes, ["MA", "FR", "REMOTE_EU", "GCC", "GLOBAL"]);
    assert.equal(matchesMarketLocation("Dubai, UAE", "AE", "GCC"), true);
    assert.equal(matchesMarketLocation("Remote - Europe", undefined, "REMOTE_EU"), true);
  });
});
