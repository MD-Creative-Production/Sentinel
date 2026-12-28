#![no_std]

use soroban_sdk::{contract, contracterror, contractevent, contractimpl, contracttype, Address, Env};

// These events describe a controlled demonstration, not actual asset transfers.
#[contractevent(data_format = "single-value")]
pub struct AdminChanged {
    pub admin: Address,
}

#[contractevent(data_format = "single-value")]
pub struct Paused {
    pub paused: bool,
}

#[contractevent(data_format = "single-value")]
pub struct Resumed {
    pub paused: bool,
}

#[contractevent(data_format = "single-value")]
pub struct DemoVolume {
    pub units: u32,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Admin,
    Paused,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum DemoError {
    NoChange = 1,
    ContractPaused = 2,
    ZeroVolume = 3,
}

#[contract]
pub struct WatchtowerDemo;

#[contractimpl]
impl WatchtowerDemo {
    pub fn __constructor(env: Env, admin: Address) {
        admin.require_auth();
        env.storage().instance().set(&Key::Admin, &admin);
        env.storage().instance().set(&Key::Paused, &false);
    }

    pub fn admin(env: Env) -> Address {
        env.storage().instance().get(&Key::Admin).unwrap()
    }

    pub fn paused(env: Env) -> bool {
        env.storage().instance().get(&Key::Paused).unwrap()
    }

    pub fn set_paused(env: Env, paused: bool) -> Result<(), DemoError> {
        Self::admin(env.clone()).require_auth();
        if Self::paused(env.clone()) == paused {
            return Err(DemoError::NoChange);
        }
        env.storage().instance().set(&Key::Paused, &paused);
        if paused {
            Paused { paused }.publish(&env);
        } else {
            Resumed { paused }.publish(&env);
        }
        Ok(())
    }

    pub fn change_admin(env: Env, new_admin: Address) -> Result<(), DemoError> {
        let previous = Self::admin(env.clone());
        previous.require_auth();
        if new_admin == previous {
            return Err(DemoError::NoChange);
        }
        // Require consent from the incoming administrator.
        new_admin.require_auth();
        env.storage().instance().set(&Key::Admin, &new_admin);
        AdminChanged { admin: new_admin }.publish(&env);
        Ok(())
    }

    pub fn record_volume(env: Env, units: u32) -> Result<(), DemoError> {
        Self::admin(env.clone()).require_auth();
        if Self::paused(env.clone()) {
            return Err(DemoError::ContractPaused);
        }
        if units == 0 {
            return Err(DemoError::ZeroVolume);
        }
        DemoVolume { units }.publish(&env);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::{testutils::{Address as _, Events}, IntoVal, Symbol, Val, Vec};

    fn check_event(env: &Env, contract: &Address, topic: &str, data: Val) {
        let topics: Vec<Val> = (Symbol::new(env, topic),).into_val(env);
        let expected: Vec<(Address, Vec<Val>, Val)> =
            soroban_sdk::vec![env, (contract.clone(), topics, data)];
        assert_eq!(env.events().all(), expected);
    }

    #[test]
    fn demo_state_and_event_shapes() {
        let env = Env::default();
        env.mock_all_auths();
        let admin = Address::generate(&env);
        let contract = env.register(WatchtowerDemo, (&admin,));
        let client = WatchtowerDemoClient::new(&env, &contract);
        assert_eq!(client.admin(), admin);
        assert!(!client.paused());

        client.record_volume(&1500);
        check_event(&env, &contract, "demo_volume", 1500u32.into_val(&env));

        client.set_paused(&true);
        check_event(&env, &contract, "paused", true.into_val(&env));
        assert!(client.paused());

        client.set_paused(&false);
        check_event(&env, &contract, "resumed", false.into_val(&env));
        assert!(!client.paused());

        let next_admin = Address::generate(&env);
        client.change_admin(&next_admin);
        check_event(&env, &contract, "admin_changed", next_admin.clone().into_val(&env));
        assert_eq!(client.admin(), next_admin);
    }

    #[test]
    #[should_panic]
    fn volume_while_paused_is_rejected() {
        let env = Env::default();
        env.mock_all_auths();
        let admin = Address::generate(&env);
        let contract = env.register(WatchtowerDemo, (&admin,));
        let client = WatchtowerDemoClient::new(&env, &contract);
        client.set_paused(&true);
        client.record_volume(&10);
    }

    #[test]
    #[should_panic]
    fn zero_volume_is_rejected() {
        let env = Env::default();
        env.mock_all_auths();
        let admin = Address::generate(&env);
        let contract = env.register(WatchtowerDemo, (&admin,));
        WatchtowerDemoClient::new(&env, &contract).record_volume(&0);
    }

    #[test]
    #[should_panic]
    fn duplicate_pause_is_rejected() {
        let env = Env::default();
        env.mock_all_auths();
        let admin = Address::generate(&env);
        let contract = env.register(WatchtowerDemo, (&admin,));
        let client = WatchtowerDemoClient::new(&env, &contract);
        client.set_paused(&true);
        client.set_paused(&true);
    }
}
