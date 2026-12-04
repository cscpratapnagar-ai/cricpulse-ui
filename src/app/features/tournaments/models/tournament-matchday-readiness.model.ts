export interface MatchdayTournamentSummary {
  id: string;
  name: string;
  format: string;
  overs: number;
  status: string;
}

export interface MatchdayFixtureReadiness {
  matchId: string;
  fixtureNumber: number | null;
  stage: string;
  matchName: string;
  teamAId: string;
  teamAName: string;
  teamBId: string;
  teamBName: string;
  status: string;
  scheduledAt: string | null;
  teamAXiCount: number;
  teamBXiCount: number;
  tossRecorded: boolean;
  scorerCount: number;
  umpireCount: number;
  streamerCount: number;
  broadcastPackageActive: boolean;
}

export interface TournamentMatchdayReadinessResponse {
  tournament: MatchdayTournamentSummary;
  fixtures: MatchdayFixtureReadiness[];
  totalFixtures: number;
}
