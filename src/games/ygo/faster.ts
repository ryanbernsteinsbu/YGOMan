/**
 * Loaded after Project Ignis's own scripts. To find Synchro Materials those try every order of the same cards, which takes
 * half a minute with 9 monsters to choose from. Only which cards are tried matters, so a set that failed isn't tried again.
 * The exception is material from the hand: some old cards count how many were picked before it. Nothing is skipped after
 * such a card, unless it uses the shared function, which doesn't.
 */
export const FASTER = `
-- Tatsunecro, Tatsunoko, T.G. Cyber Magician and Mecha Phantom Beast Blue Impala have their own version that doesn't count either.
local anyorder = {[3096468] = true, [55863245] = true, [64910482] = true, [67489919] = true}
local failed, bits, count
local function bit(card)
	if bits[card] == nil then
		bits[card] = 1 << count
		count = count + 1
		for _, effect in ipairs({card:GetCardEffect(EFFECT_HAND_SYNCHRO + EFFECT_SYNCHRO_CHECK)}) do
			if not anyorder[effect:GetLabel()] then bits[card] = false end
		end
	end
	return bits[card]
end
local function mask(group, all)
	for card in group:Iter() do
		local one = bit(card)
		if not one then return nil end
		all = all | one
	end
	return all
end
local function remember(name, at)
	local check = Synchro[name]
	Synchro[name] = function(card, ...)
		if not failed then
			failed, bits, count = {}, {}, 0
			local ok, result = pcall(check, card, ...)
			failed = nil
			if not ok then error(result, 0) end
			return result
		end
		local tuners, others = select(at, ...)
		local own = bit(card)
		local tuner = own and mask(tuners, name == "CheckP41" and own or 0)
		local other = own and mask(others, name == "CheckP42" and own or 0)
		if not tuner or not other or count > 60 then return check(card, ...) end
		local key = name .. tuner .. "," .. other
		if failed[key] then return false end
		local result = check(card, ...)
		if not result then failed[key] = true end
		return result
	end
end
if Synchro then
	remember("CheckP41", 3)
	remember("CheckP42", 2)
	local create = Synchro.CreateHandMaterialEffect
	Synchro.CreateHandMaterialEffect = function(card, id, ...)
		anyorder[id] = true
		return create(card, id, ...)
	end
end
`;
