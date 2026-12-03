export class FollowKeyMissingError extends TypeError {
  override readonly name = "FollowKeyMissingError";

  constructor(follower: string, followed: string) {
    super(
      `Slot "${follower}" follows "${followed}", so createNavigationRuntime needs follow.${follower}: (link) => key`
    );
  }
}
