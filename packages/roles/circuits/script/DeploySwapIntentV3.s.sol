// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "forge-std/Script.sol";
import {SwapIntentVerifierV3} from "../build/SwapIntentVerifierV3.sol";

contract DeploySwapIntentV3Verifier is Script {
    function run() external {
        uint256 deployerPrivateKey = vm.envUint("AGENT_PRIVATE_KEY");

        vm.startBroadcast(deployerPrivateKey);

        SwapIntentVerifierV3 verifier = new SwapIntentVerifierV3();

        vm.stopBroadcast();

        console.log("SwapIntentVerifierV3 deployed at:", address(verifier));
    }
}
